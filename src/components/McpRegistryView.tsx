import { useMemo, useState } from 'react';
import { Play, RefreshCw, Search } from 'lucide-react';
import type {
  AgentListing,
  McpServer,
  MicropaymentReceipt,
  PayPerCallProtocol,
} from '../types/marketplace';
import type { PayPerCallInvokeParams } from './PayPerCallPanel';

interface McpRegistryViewProps {
  servers: McpServer[];
  agents: AgentListing[];
  selectedServerId: string;
  onSelectServer: (serverId: string) => void;
  onToggleServerStatus: (serverId: string) => void;
  onProbeServer: (serverId: string) => void;
  onExecutePayPerCall?: (
    params: PayPerCallInvokeParams,
  ) => Promise<{ ok: boolean; receipt?: MicropaymentReceipt; error?: string; code?: string }>;
}

export function McpRegistryView({
  servers,
  agents,
  selectedServerId,
  onSelectServer,
  onToggleServerStatus,
  onProbeServer,
  onExecutePayPerCall,
}: McpRegistryViewProps) {
  const [search, setSearch] = useState('');
  const [probeNotice, setProbeNotice] = useState<string | null>(null);
  const [testAgentId, setTestAgentId] = useState<string>(
    () => agents.find((a) => a.payPerCall.enabled)?.id ?? agents[0]?.id ?? '',
  );
  const [testProtocol, setTestProtocol] = useState<PayPerCallProtocol>('MPP');
  const [invokingTool, setInvokingTool] = useState<string | null>(null);
  const [callFeedback, setCallFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return servers;
    return servers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.tools.some((t) => t.name.toLowerCase().includes(q)),
    );
  }, [servers, search]);

  const selectedServer =
    servers.find((s) => s.id === selectedServerId) ?? filtered[0] ?? servers[0] ?? null;

  const handleProbe = (srv: McpServer) => {
    onProbeServer(srv.id);
    setProbeNotice(`tools/list verified on ${srv.slug} (${srv.tools.length} tools exposed)`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: MCP Server Directory */}
      <section
        aria-label="MCP server directory"
        className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Model Context Protocol Registry
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Standardized enterprise tool servers exposed to hired agents with OAuth 2.1 and mTLS isolation
            </p>
          </div>
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search MCP servers or tools"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search servers, slugs, or tool names..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <ul className="divide-y divide-slate-200" data-testid="mcp-server-list">
          {filtered.map((srv) => {
            const isSelected = selectedServer?.id === srv.id;
            return (
              <li key={srv.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectServer(srv.id);
                    setProbeNotice(null);
                    setCallFeedback(null);
                  }}
                  className={`w-full text-left px-5 py-4 transition-colors block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono text-slate-800 font-medium">{srv.slug}</span>
                        <span aria-hidden="true">·</span>
                        <span>{srv.transport}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            srv.status === 'connected'
                              ? 'text-emerald-700'
                              : srv.status === 'degraded'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {srv.status === 'connected'
                            ? 'Connected'
                            : srv.status === 'degraded'
                              ? 'Degraded'
                              : 'Disconnected'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900">{srv.name}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {srv.category} · {srv.authScheme} · {srv.tools.length} exposed tools
                      </p>
                    </div>

                    <div className="text-right shrink-0 font-mono tabular-nums text-xs">
                      <p className="font-semibold text-slate-900">{srv.latencyMs}ms</p>
                      <p className="text-slate-500 mt-0.5">{srv.callsToday.toLocaleString()} calls</p>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Right: Tool Schema & Auth Inspector */}
      <section
        aria-label="MCP tool schema inspector"
        className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        {!selectedServer ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Select an MCP server to inspect its transport and tool schemas.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            <div className="p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-slate-600">{selectedServer.slug}</span>
                <span
                  className={`text-xs font-semibold ${
                    selectedServer.status === 'connected' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {selectedServer.status === 'connected' ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <h3 className="mt-1 text-base font-semibold text-slate-900">{selectedServer.name}</h3>
              <p className="mt-1 text-xs font-mono text-slate-500 break-all">
                {selectedServer.endpoint}
              </p>

              <div className="mt-4 grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500 block">Transport</span>
                  <span className="font-mono font-medium text-slate-900">
                    {selectedServer.transport}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Auth</span>
                  <span className="font-medium text-slate-900">{selectedServer.authScheme}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Rate Limit</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {selectedServer.rateLimitRpm} rpm
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleProbe(selectedServer)}
                  disabled={selectedServer.status === 'disconnected'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Probe tools/list
                </button>
                <button
                  type="button"
                  onClick={() => onToggleServerStatus(selectedServer.id)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                >
                  {selectedServer.status === 'connected' ? 'Disconnect Server' : 'Reconnect Server'}
                </button>
              </div>

              {probeNotice && (
                <p className="mt-3 text-xs font-mono text-emerald-700" role="status">
                  {probeNotice}
                </p>
              )}
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  Exposed MCP Tool Schemas ({selectedServer.tools.length})
                </h4>
                <span className="text-[11px] font-mono text-slate-500">
                  HTTP 402 · MPP &amp; x402 metered
                </span>
              </div>

              {onExecutePayPerCall && agents.length > 0 && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-8">
                      <label htmlFor="mcp-test-agent" className="sr-only">
                        Calling agent for pay-per-call test
                      </label>
                      <select
                        id="mcp-test-agent"
                        value={testAgentId}
                        onChange={(e) => {
                          setTestAgentId(e.target.value);
                          setCallFeedback(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            Caller: {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div
                      role="group"
                      aria-label="Test call payment protocol"
                      className="sm:col-span-4 grid grid-cols-2 gap-1 p-0.5 bg-slate-100 border border-slate-200 rounded"
                    >
                      {(['MPP', 'x402'] as const).map((proto) => (
                        <button
                          key={proto}
                          type="button"
                          onClick={() => {
                            setTestProtocol(proto);
                            setCallFeedback(null);
                          }}
                          className={`py-1 text-[11px] font-mono font-semibold rounded transition-colors ${
                            testProtocol === proto
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {proto}
                        </button>
                      ))}
                    </div>
                  </div>
                  {callFeedback && (
                    <p
                      role={callFeedback.ok ? 'status' : 'alert'}
                      className={`text-[11px] font-mono ${
                        callFeedback.ok ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {callFeedback.message}
                    </p>
                  )}
                </div>
              )}

              <ul className="divide-y divide-slate-200">
                {selectedServer.tools.map((tool) => {
                  const price = tool.callPriceUsd ?? 0.025;
                  const protocols = tool.acceptedPaymentProtocols ?? ['MPP', 'x402'];
                  const isRunning = invokingTool === tool.name;
                  return (
                    <li key={tool.name} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-900">
                          {tool.name}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            tool.requiresApproval ? 'text-amber-700' : 'text-slate-500'
                          }`}
                        >
                          {tool.requiresApproval ? 'Requires HITL Gate' : 'Read-Only Safe'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        {tool.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                          params: ({tool.parameters.join(', ')}) · ${price.toFixed(3)}/call ·{' '}
                          {protocols.join(' · ')}
                        </p>
                        {onExecutePayPerCall && (
                          <button
                            type="button"
                            disabled={selectedServer.status === 'disconnected' || isRunning}
                            onClick={async () => {
                              setInvokingTool(tool.name);
                              setCallFeedback(null);
                              try {
                                const res = await onExecutePayPerCall({
                                  agentId: testAgentId,
                                  mcpServerId: selectedServer.id,
                                  toolName: tool.name,
                                  protocol: testProtocol,
                                  amountUsd: price,
                                });
                                if (!res.ok) {
                                  setCallFeedback({
                                    ok: false,
                                    message: res.error ?? 'Pay-per-call invocation failed.',
                                  });
                                } else if (res.receipt) {
                                  setCallFeedback({
                                    ok: true,
                                    message: `${res.receipt.protocol} 402→200 settled $${res.receipt.amountUsd.toFixed(4)} (${res.receipt.transactionRef})`,
                                  });
                                }
                              } finally {
                                setInvokingTool(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-white border border-slate-200 hover:bg-blue-50 disabled:text-slate-400 disabled:bg-slate-50 rounded transition-colors whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            {isRunning ? '402...' : `Pay ${testProtocol} ($${price.toFixed(3)})`}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
