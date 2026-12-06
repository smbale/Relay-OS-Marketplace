import { useMemo, useState } from 'react';
import { FileCode2, Plus, Search, X } from 'lucide-react';
import type {
  AgentListing,
  AgentPayPerCallConfig,
  AgentRegistrationInput,
  AgentVertical,
  ComplianceStandard,
  McpServer,
  MppPaymentRail,
  PayPerCallProtocol,
  X402Network,
} from '../types/marketplace';
import { calculateSurgeMultiplier, validateAgentRegistration } from '../engine/dispatch';
import { MPP_RAIL_METADATA, X402_NETWORK_METADATA } from '../engine/payPerCall';

interface MarketplaceViewProps {
  agents: AgentListing[];
  mcpServers: McpServer[];
  inspectedAgentId: string | null;
  onInspectAgent: (agentId: string | null) => void;
  onToggleAvailability: (agentId: string) => void;
  onRegisterAgent: (input: AgentRegistrationInput) => void;
  onHireVertical: (vertical: AgentVertical) => void;
  onSetupProviderPayouts?: (
    agent: AgentListing,
  ) => Promise<{ ok: boolean; accountId?: string; onboardingUrl?: string; error?: string }>;
  onUpdateAgentPayPerCall?: (agentId: string, config: AgentPayPerCallConfig) => void;
}

const VERTICALS: ('All' | AgentVertical)[] = [
  'All',
  'Compliance & Audit',
  'FinOps & Treasury',
  'Legal & Contracts',
  'Supply Chain',
  'Clinical & Life Sciences',
];

const COMPLIANCE_OPTIONS: ComplianceStandard[] = [
  'SOC2-Type2',
  'ISO-42001',
  'HIPAA',
  'Zero-Data-Retention',
];

const INITIAL_FORM: AgentRegistrationInput = {
  name: '',
  provider: '',
  vertical: 'Compliance & Audit',
  endpointUrl: '',
  summary: '',
  skillName: '',
  skillDescription: '',
  baseTaskRateUsd: '55',
  maxConcurrency: '6',
  compliance: ['SOC2-Type2'],
  supportedMcpServerIds: ['mcp-postgres-ro'],
};

export function MarketplaceView({
  agents,
  mcpServers,
  inspectedAgentId,
  onInspectAgent,
  onToggleAvailability,
  onRegisterAgent,
  onHireVertical,
  onSetupProviderPayouts,
  onUpdateAgentPayPerCall,
}: MarketplaceViewProps) {
  const [search, setSearch] = useState('');
  const [verticalFilter, setVerticalFilter] = useState<'All' | AgentVertical>('All');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [registerOpen, setRegisterOpen] = useState(false);
  const [form, setForm] = useState<AgentRegistrationInput>(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [payoutFeedback, setPayoutFeedback] = useState<{
    agentId: string;
    message: string;
    url?: string;
    isError?: boolean;
  } | null>(null);
  const [settingUpPayouts, setSettingUpPayouts] = useState(false);

  const filteredAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((agent) => {
      if (verticalFilter !== 'All' && agent.vertical !== verticalFilter) return false;
      if (availabilityFilter === 'online' && agent.availability === 'offline') return false;
      if (availabilityFilter === 'offline' && agent.availability !== 'offline') return false;
      if (!q) return true;
      return (
        agent.name.toLowerCase().includes(q) ||
        agent.provider.toLowerCase().includes(q) ||
        agent.summary.toLowerCase().includes(q) ||
        agent.vertical.toLowerCase().includes(q)
      );
    });
  }, [agents, search, verticalFilter, availabilityFilter]);

  const inspectedAgent = agents.find((a) => a.id === inspectedAgentId) ?? null;

  const handleSubmitRegistration = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateAgentRegistration(form);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors({});
    onRegisterAgent(form);
    setForm(INITIAL_FORM);
    setRegisterOpen(false);
  };

  const toggleFormCompliance = (std: ComplianceStandard) => {
    setForm((prev) => ({
      ...prev,
      compliance: prev.compliance.includes(std)
        ? prev.compliance.filter((c) => c !== std)
        : [...prev.compliance, std],
    }));
  };

  const toggleFormMcp = (serverId: string) => {
    setForm((prev) => ({
      ...prev,
      supportedMcpServerIds: prev.supportedMcpServerIds.includes(serverId)
        ? prev.supportedMcpServerIds.filter((id) => id !== serverId)
        : [...prev.supportedMcpServerIds, serverId],
    }));
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Vertical AI Agent Fleet</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supply-side registry of A2A-compliant specialist agents available for on-demand dispatch
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Register Agent
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search agents by name, provider, or vertical"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search agents, providers, or skills..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div
            role="group"
            aria-label="Filter agents by availability"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: 'all', label: 'All Fleet' },
                { id: 'online', label: 'Online' },
                { id: 'offline', label: 'Offline' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAvailabilityFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  availabilityFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Vertical filter bar */}
        <div
          role="tablist"
          aria-label="Filter agents by vertical"
          className="flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          {VERTICALS.map((v) => {
            const active = verticalFilter === v;
            const surge = v === 'All' ? null : calculateSurgeMultiplier(agents, v);
            return (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setVerticalFilter(v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {v}
                {surge !== null && surge > 1.1 && (
                  <span
                    className={`ml-1.5 font-mono tabular-nums ${
                      active ? 'text-amber-300' : 'text-amber-700'
                    }`}
                  >
                    {surge.toFixed(2)}x
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* High-density Fleet Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredAgents.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">No agents match your filters</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your search criteria or register a new A2A specialist agent.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse" data-testid="agent-fleet-table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Agent &amp; Provider</th>
                  <th className="py-3 px-4">Vertical &amp; Compliance</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Base Rate</th>
                  <th className="py-3 px-4 text-right">SLA / Latency</th>
                  <th className="py-3 px-4 text-right">Load</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredAgents.map((agent) => (
                  <tr key={agent.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 max-w-[260px]">
                      <p className="font-semibold text-slate-900 text-sm">{agent.name}</p>
                      <p className="text-slate-500 mt-0.5 truncate">
                        {agent.provider} · {agent.supportedMcpServerIds.length} MCP bindings
                      </p>
                    </td>
                    <td className="py-3.5 px-4 max-w-[220px]">
                      <p className="font-medium text-slate-800">{agent.vertical}</p>
                      <p className="text-slate-500 mt-0.5 truncate">
                        {agent.compliance.join(' · ')}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          agent.availability === 'online'
                            ? 'text-emerald-700'
                            : agent.availability === 'busy'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {agent.availability === 'online'
                          ? 'Online'
                          : agent.availability === 'busy'
                            ? 'High Load'
                            : 'Offline'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <p className="font-semibold text-slate-900">
                        ${agent.baseTaskRateUsd.toFixed(0)}
                        <span className="font-normal text-slate-500">
                          {' '}
                          +${agent.estimatedComputeUsd}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {agent.payPerCall.enabled && agent.payPerCall.supportedProtocols.length > 0
                          ? `${agent.payPerCall.supportedProtocols.join(' · ')} · $${agent.payPerCall.perCallRateUsd.toFixed(3)}/call`
                          : 'Pay-per-call off'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <p className="text-slate-900">{agent.slaCompliancePct.toFixed(1)}%</p>
                      <p className="text-slate-500">{agent.avgLatencySec}s p95</p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                      {agent.activeJobs} / {agent.maxConcurrency}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectAgent(agent.id)}
                          aria-label={`Inspect A2A card for ${agent.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded transition-colors"
                        >
                          <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
                          A2A Card
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleAvailability(agent.id)}
                          aria-label={
                            agent.availability === 'offline'
                              ? `Bring ${agent.name} online`
                              : `Take ${agent.name} offline`
                          }
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                        >
                          {agent.availability === 'offline' ? 'Go Online' : 'Go Offline'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onHireVertical(agent.vertical)}
                          aria-label={`Hire ${agent.name}`}
                          className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded transition-colors"
                        >
                          Hire
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* A2A Agent Card Inspector Modal */}
      {inspectedAgent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="a2a-card-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 id="a2a-card-modal-title" className="text-base font-semibold text-slate-900">
                  {inspectedAgent.name} — A2A Agent Card
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {inspectedAgent.endpointUrl}/.well-known/agent.json
                </p>
              </div>
              <button
                type="button"
                onClick={() => onInspectAgent(null)}
                aria-label="Close A2A Agent Card inspector"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs pb-4 border-b border-slate-200">
                <div>
                  <span className="text-slate-500 block">Protocol Version</span>
                  <span className="font-mono font-medium text-slate-900">
                    A2A {inspectedAgent.agentCard.protocolVersion}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Auth Schemes</span>
                  <span className="font-mono font-medium text-slate-900">
                    {inspectedAgent.agentCard.authentication.schemes.join(', ')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Streaming SSE</span>
                  <span className="font-medium text-slate-900">
                    {inspectedAgent.agentCard.capabilities.streaming ? 'Supported' : 'Polling Only'}
                  </span>
                </div>
              </div>

              {onSetupProviderPayouts && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Stripe Connect Provider Payouts (88% Share)
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {inspectedAgent.stripeConnectAccountId
                          ? `Connected account: ${inspectedAgent.stripeConnectAccountId}`
                          : `Onboard ${inspectedAgent.provider} for automated SLA-verified escrow disbursements.`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={settingUpPayouts}
                      onClick={async () => {
                        setSettingUpPayouts(true);
                        setPayoutFeedback(null);
                        try {
                          const res = await onSetupProviderPayouts(inspectedAgent);
                          if (!res.ok) {
                            setPayoutFeedback({
                              agentId: inspectedAgent.id,
                              message: res.error || 'Unable to start Stripe Connect onboarding.',
                              isError: true,
                            });
                          } else {
                            setPayoutFeedback({
                              agentId: inspectedAgent.id,
                              message: `Connect Express account ${res.accountId} ready.`,
                              url: res.onboardingUrl,
                            });
                          }
                        } finally {
                          setSettingUpPayouts(false);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      {settingUpPayouts ? 'Initializing...' : 'Onboard Stripe Connect'}
                    </button>
                  </div>
                  {payoutFeedback && payoutFeedback.agentId === inspectedAgent.id && (
                    <p
                      className={`text-xs ${
                        payoutFeedback.isError ? 'text-amber-800' : 'text-emerald-700'
                      }`}
                    >
                      {payoutFeedback.message}{' '}
                      {payoutFeedback.url && (
                        <a
                          href={payoutFeedback.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline text-blue-700 font-medium"
                        >
                          Continue onboarding
                        </a>
                      )}
                    </p>
                  )}
                </div>
              )}

              {onUpdateAgentPayPerCall && (
                <div
                  className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3"
                  data-testid="agent-pay-per-call-policy"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Autonomous Pay-Per-Call Policy (MPP &amp; x402)
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Configure HTTP 402 rails and spend guardrails published on this agent&apos;s A2A card
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inspectedAgent.payPerCall.enabled}
                        onChange={(e) =>
                          onUpdateAgentPayPerCall(inspectedAgent.id, {
                            ...inspectedAgent.payPerCall,
                            enabled: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>Enabled</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="block text-[11px] font-medium text-slate-600 mb-1">
                        Allowed HTTP 402 Protocols
                      </span>
                      <div className="flex items-center gap-4">
                        {(['MPP', 'x402'] as PayPerCallProtocol[]).map((proto) => {
                          const checked = inspectedAgent.payPerCall.supportedProtocols.includes(proto);
                          return (
                            <label
                              key={proto}
                              className="inline-flex items-center gap-1.5 font-mono text-slate-800 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const nextProtocols = checked
                                    ? inspectedAgent.payPerCall.supportedProtocols.filter(
                                        (p) => p !== proto,
                                      )
                                    : [...inspectedAgent.payPerCall.supportedProtocols, proto];
                                  const nextPreferred = nextProtocols.includes(
                                    inspectedAgent.payPerCall.preferredProtocol,
                                  )
                                    ? inspectedAgent.payPerCall.preferredProtocol
                                    : (nextProtocols[0] ?? 'MPP');
                                  onUpdateAgentPayPerCall(inspectedAgent.id, {
                                    ...inspectedAgent.payPerCall,
                                    supportedProtocols: nextProtocols,
                                    preferredProtocol: nextPreferred,
                                  });
                                }}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <span>{proto}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="policy-preferred-proto"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        Preferred Protocol
                      </label>
                      <select
                        id="policy-preferred-proto"
                        value={inspectedAgent.payPerCall.preferredProtocol}
                        onChange={(e) =>
                          onUpdateAgentPayPerCall(inspectedAgent.id, {
                            ...inspectedAgent.payPerCall,
                            preferredProtocol: e.target.value as PayPerCallProtocol,
                          })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="MPP">MPP (IETF / Stripe Tempo)</option>
                        <option value="x402">x402 v2 (Base / Solana)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="policy-mpp-rail"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        MPP Settlement Rail
                      </label>
                      <select
                        id="policy-mpp-rail"
                        value={inspectedAgent.payPerCall.mppRail}
                        onChange={(e) =>
                          onUpdateAgentPayPerCall(inspectedAgent.id, {
                            ...inspectedAgent.payPerCall,
                            mppRail: e.target.value as MppPaymentRail,
                          })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {(Object.keys(MPP_RAIL_METADATA) as MppPaymentRail[]).map((r) => (
                          <option key={r} value={r}>
                            {MPP_RAIL_METADATA[r].label} ({MPP_RAIL_METADATA[r].asset})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="policy-x402-net"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        x402 Network
                      </label>
                      <select
                        id="policy-x402-net"
                        value={inspectedAgent.payPerCall.x402Network}
                        onChange={(e) =>
                          onUpdateAgentPayPerCall(inspectedAgent.id, {
                            ...inspectedAgent.payPerCall,
                            x402Network: e.target.value as X402Network,
                          })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {(Object.keys(X402_NETWORK_METADATA) as X402Network[]).map((n) => (
                          <option key={n} value={n}>
                            {X402_NETWORK_METADATA[n].label} ({n})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="policy-max-call"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        Max Auto-Approve / Call (USD)
                      </label>
                      <input
                        id="policy-max-call"
                        type="number"
                        step="0.001"
                        min="0.001"
                        max="25"
                        value={inspectedAgent.payPerCall.maxAutonomousCallUsd}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val) && val >= 0.001 && val <= 25) {
                            onUpdateAgentPayPerCall(inspectedAgent.id, {
                              ...inspectedAgent.payPerCall,
                              maxAutonomousCallUsd: val,
                            });
                          }
                        }}
                        className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="policy-daily-cap"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        Daily Spend Cap (USD)
                      </label>
                      <input
                        id="policy-daily-cap"
                        type="number"
                        step="1"
                        min="0.1"
                        max="1000"
                        value={inspectedAgent.payPerCall.dailySpendCapUsd}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val) && val >= 0.1 && val <= 1000) {
                            onUpdateAgentPayPerCall(inspectedAgent.id, {
                              ...inspectedAgent.payPerCall,
                              dailySpendCapUsd: val,
                            });
                          }
                        }}
                        className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2">
                  Canonical /.well-known/agent.json Manifest
                </h4>
                <pre
                  className="bg-slate-950 text-slate-100 p-4 rounded-md text-xs font-mono overflow-x-auto leading-relaxed"
                  data-testid="a2a-card-json"
                >
                  {JSON.stringify(inspectedAgent.agentCard, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Register New Agent Modal */}
      {registerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-agent-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 id="register-agent-title" className="text-base font-semibold text-slate-900">
                  Register Specialist AI Agent
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Publish an A2A Agent Card and configure MCP tool compatibility for marketplace dispatch
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegisterOpen(false)}
                aria-label="Close register agent dialog"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRegistration} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700">
                    Agent Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g., Sentinel Cloud Compliance"
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.name && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reg-provider"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Provider Organization
                  </label>
                  <input
                    id="reg-provider"
                    type="text"
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                    placeholder="e.g., Horizon Security Systems"
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.provider && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.provider}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-vertical"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Vertical Domain
                  </label>
                  <select
                    id="reg-vertical"
                    value={form.vertical}
                    onChange={(e) =>
                      setForm({ ...form, vertical: e.target.value as AgentVertical })
                    }
                    className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {VERTICALS.filter((v): v is AgentVertical => v !== 'All').map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="reg-endpoint"
                    className="block text-xs font-medium text-slate-700"
                  >
                    A2A Endpoint URL (HTTPS)
                  </label>
                  <input
                    id="reg-endpoint"
                    type="text"
                    value={form.endpointUrl}
                    onChange={(e) => setForm({ ...form, endpointUrl: e.target.value })}
                    placeholder="https://a2a.provider.io/agent"
                    className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.endpointUrl && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.endpointUrl}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-1">
                  <label htmlFor="reg-skill" className="block text-xs font-medium text-slate-700">
                    Primary A2A Skill
                  </label>
                  <input
                    id="reg-skill"
                    type="text"
                    value={form.skillName}
                    onChange={(e) => setForm({ ...form, skillName: e.target.value })}
                    placeholder="e.g., IAM Policy Audit"
                    className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.skillName && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.skillName}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="reg-rate" className="block text-xs font-medium text-slate-700">
                    Base Rate (USD)
                  </label>
                  <input
                    id="reg-rate"
                    type="number"
                    value={form.baseTaskRateUsd}
                    onChange={(e) => setForm({ ...form, baseTaskRateUsd: e.target.value })}
                    className="mt-1 w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.baseTaskRateUsd && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.baseTaskRateUsd}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reg-concurrency"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Max Concurrency
                  </label>
                  <input
                    id="reg-concurrency"
                    type="number"
                    value={form.maxConcurrency}
                    onChange={(e) => setForm({ ...form, maxConcurrency: e.target.value })}
                    className="mt-1 w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {formErrors.maxConcurrency && (
                    <p className="mt-1 text-xs text-red-700" role="alert">
                      {formErrors.maxConcurrency}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="reg-summary" className="block text-xs font-medium text-slate-700">
                  Capability Summary
                </label>
                <textarea
                  id="reg-summary"
                  rows={2}
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  placeholder="Briefly describe the specialist domain workflow and output guarantees."
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Compliance Attestations
                </span>
                <div className="flex flex-wrap gap-3">
                  {COMPLIANCE_OPTIONS.map((std) => (
                    <label
                      key={std}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={form.compliance.includes(std)}
                        onChange={() => toggleFormCompliance(std)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>{std}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Supported MCP Tool Servers
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {mcpServers.map((srv) => (
                    <label
                      key={srv.id}
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={form.supportedMcpServerIds.includes(srv.id)}
                        onChange={() => toggleFormMcp(srv.id)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span className="truncate">{srv.slug}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setRegisterOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
                >
                  Publish Agent Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
