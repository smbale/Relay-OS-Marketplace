import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Play } from 'lucide-react';
import type {
  AgentListing,
  McpServer,
  MicropaymentReceipt,
  MppPaymentRail,
  PayPerCallProtocol,
  X402Network,
} from '../types/marketplace';
import {
  MPP_RAIL_METADATA,
  X402_NETWORK_METADATA,
  summarizeMicropayments,
  usdToAssetAtomicUnits,
} from '../engine/payPerCall';

export interface PayPerCallInvokeParams {
  agentId: string;
  mcpServerId: string;
  toolName: string;
  protocol: PayPerCallProtocol;
  amountUsd: number;
  mppRail?: MppPaymentRail;
  x402Network?: X402Network;
}

interface PayPerCallPanelProps {
  agents: AgentListing[];
  mcpServers: McpServer[];
  micropayments: MicropaymentReceipt[];
  onExecutePayPerCall: (
    params: PayPerCallInvokeParams,
  ) => Promise<{ ok: boolean; receipt?: MicropaymentReceipt; error?: string; code?: string }>;
}

interface ToolOption {
  key: string;
  serverId: string;
  serverSlug: string;
  toolName: string;
  priceUsd: number;
  acceptedProtocols: PayPerCallProtocol[];
}

export function PayPerCallPanel({
  agents,
  mcpServers,
  micropayments,
  onExecutePayPerCall,
}: PayPerCallPanelProps) {
  const toolOptions = useMemo<ToolOption[]>(() => {
    const list: ToolOption[] = [];
    for (const srv of mcpServers) {
      for (const tool of srv.tools) {
        list.push({
          key: `${srv.id}::${tool.name}`,
          serverId: srv.id,
          serverSlug: srv.slug,
          toolName: tool.name,
          priceUsd: tool.callPriceUsd ?? 0.025,
          acceptedProtocols: tool.acceptedPaymentProtocols ?? ['MPP', 'x402'],
        });
      }
    }
    return list;
  }, [mcpServers]);

  const defaultAgent = agents.find((a) => a.payPerCall.enabled) ?? agents[0];
  const defaultTool = toolOptions[0];

  const [selectedAgentId, setSelectedAgentId] = useState<string>(defaultAgent?.id ?? '');
  const [selectedToolKey, setSelectedToolKey] = useState<string>(defaultTool?.key ?? '');
  const [protocol, setProtocol] = useState<PayPerCallProtocol>(
    defaultAgent?.payPerCall.preferredProtocol ?? 'MPP',
  );
  const [mppRail, setMppRail] = useState<MppPaymentRail>(
    defaultAgent?.payPerCall.mppRail ?? 'stripe-tempo-usdc',
  );
  const [x402Network, setX402Network] = useState<X402Network>(
    defaultAgent?.payPerCall.x402Network ?? 'eip155:8453',
  );
  const [amountInput, setAmountInput] = useState<string>(
    (defaultTool?.priceUsd ?? 0.025).toFixed(3),
  );
  const [protocolFilter, setProtocolFilter] = useState<'ALL' | PayPerCallProtocol>('ALL');
  const [expandedReceiptId, setExpandedReceiptId] = useState<string | null>(
    micropayments[0]?.id ?? null,
  );
  const [executing, setExecuting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    detail?: string;
  } | null>(null);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? agents[0];
  const selectedTool = toolOptions.find((t) => t.key === selectedToolKey) ?? toolOptions[0];

  const summary = useMemo(() => summarizeMicropayments(micropayments), [micropayments]);

  const filteredReceipts = useMemo(() => {
    if (protocolFilter === 'ALL') return micropayments;
    return micropayments.filter((r) => r.protocol === protocolFilter);
  }, [micropayments, protocolFilter]);

  const parsedAmount = Number(amountInput);
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const previewAsset =
    protocol === 'MPP' ? MPP_RAIL_METADATA[mppRail].asset : X402_NETWORK_METADATA[x402Network].asset;
  const previewAtomic = validAmount > 0 ? usdToAssetAtomicUnits(validAmount, previewAsset) : '0';

  const handleAgentChange = (nextAgentId: string) => {
    setSelectedAgentId(nextAgentId);
    const nextAgent = agents.find((a) => a.id === nextAgentId);
    if (nextAgent) {
      setProtocol(nextAgent.payPerCall.preferredProtocol);
      setMppRail(nextAgent.payPerCall.mppRail);
      setX402Network(nextAgent.payPerCall.x402Network);
    }
    setFeedback(null);
  };

  const handleToolChange = (nextKey: string) => {
    setSelectedToolKey(nextKey);
    const nextTool = toolOptions.find((t) => t.key === nextKey);
    if (nextTool) {
      setAmountInput(nextTool.priceUsd.toFixed(3));
    }
    setFeedback(null);
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !selectedTool) return;
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.001 || parsedAmount > 25) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid per-call amount between $0.001 and $25.00.',
      });
      return;
    }

    setExecuting(true);
    setFeedback(null);
    try {
      const res = await onExecutePayPerCall({
        agentId: selectedAgent.id,
        mcpServerId: selectedTool.serverId,
        toolName: selectedTool.toolName,
        protocol,
        amountUsd: parsedAmount,
        mppRail,
        x402Network,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error ?? 'Pay-per-call invocation rejected.',
          detail: res.code,
        });
      } else if (res.receipt) {
        setExpandedReceiptId(res.receipt.id);
        setFeedback({
          type: 'success',
          message: `HTTP 402 → 200 settled $${res.receipt.amountUsd.toFixed(4)} (${Number(res.receipt.atomicUnits).toLocaleString()} ${res.receipt.asset}) via ${res.receipt.protocol}.`,
          detail: `${res.receipt.transactionRef} · ${res.receipt.latencyMs}ms`,
        });
      }
    } finally {
      setExecuting(false);
    }
  };

  return (
    <section
      aria-label="Pay-Per-Call Micropayment Rails"
      data-testid="pay-per-call-panel"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Pay-Per-Call Agent Micropayments (MPP &amp; x402)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Autonomous HTTP 402 tool settlement via IETF/Stripe Machine Payments Protocol (MPP) and Coinbase x402 v2
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 sm:whitespace-nowrap">
          HTTP 402 · Replay-Protected HMAC · Per-Agent Spend Caps
        </div>
      </div>

      {/* 4-column Micropayment Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200">
        <div className="p-4 border-b border-r border-slate-200 lg:border-b-0">
          <p className="text-xs font-medium text-slate-500">Micropayment Volume</p>
          <p
            className="mt-1 text-xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="micropayment-total-volume"
          >
            ${summary.totalSpendUsd.toFixed(4)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.settledCalls} settled calls
          </p>
        </div>

        <div className="p-4 border-b border-slate-200 lg:border-b-0 lg:border-r">
          <p className="text-xs font-medium text-slate-500">MPP Volume (Stripe / Tempo)</p>
          <p
            className="mt-1 text-xl font-semibold text-blue-700 font-mono tabular-nums"
            data-testid="micropayment-mpp-volume"
          >
            ${summary.mppSpendUsd.toFixed(4)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.mppCalls} calls · WWW-Authenticate: Payment
          </p>
        </div>

        <div className="p-4 border-r border-slate-200">
          <p className="text-xs font-medium text-slate-500">x402 v2 Volume (Base / Solana)</p>
          <p
            className="mt-1 text-xl font-semibold text-emerald-700 font-mono tabular-nums"
            data-testid="micropayment-x402-volume"
          >
            ${summary.x402SpendUsd.toFixed(4)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {summary.x402Calls} calls · PAYMENT-SIGNATURE
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Avg 402 Round-Trip</p>
          <p className="mt-1 text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {summary.avgLatencyMs}ms
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            402 Challenge → Sign → 200 Receipt
          </p>
        </div>
      </div>

      {/* Interactive Live HTTP 402 Pay-Per-Call Execution Console */}
      <form onSubmit={handleExecute} className="p-5 border-b border-slate-200 bg-slate-50/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900">
            Execute Live HTTP 402 Agent-to-MCP Call
          </h3>
          {selectedAgent && (
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              Agent policy: {selectedAgent.payPerCall.enabled ? 'Enabled' : 'Disabled'} ·{' '}
              {selectedAgent.payPerCall.supportedProtocols.join(' / ') || 'None'} · Max $
              {selectedAgent.payPerCall.maxAutonomousCallUsd.toFixed(2)}/call · $
              {selectedAgent.payPerCall.dailySpendCapUsd.toFixed(2)}/day
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-end">
          <div className="xl:col-span-3">
            <label htmlFor="ppc-agent" className="block text-[11px] font-medium text-slate-600">
              Calling AI Agent
            </label>
            <select
              id="ppc-agent"
              value={selectedAgent?.id ?? ''}
              onChange={(e) => handleAgentChange(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name} ({agent.payPerCall.supportedProtocols.join('/') || 'Disabled'})
                </option>
              ))}
            </select>
          </div>

          <div className="xl:col-span-3">
            <label htmlFor="ppc-tool" className="block text-[11px] font-medium text-slate-600">
              Target MCP Server &amp; Tool
            </label>
            <select
              id="ppc-tool"
              value={selectedTool?.key ?? ''}
              onChange={(e) => handleToolChange(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {toolOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.serverSlug} / {opt.toolName} (${opt.priceUsd.toFixed(3)})
                </option>
              ))}
            </select>
          </div>

          <div className="xl:col-span-2">
            <span className="block text-[11px] font-medium text-slate-600">Payment Protocol</span>
            <div
              role="group"
              aria-label="Select pay-per-call protocol"
              className="mt-1 grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md"
            >
              {(['MPP', 'x402'] as const).map((proto) => (
                <button
                  key={proto}
                  type="button"
                  onClick={() => {
                    setProtocol(proto);
                    setFeedback(null);
                  }}
                  data-testid={`ppc-protocol-${proto.toLowerCase()}`}
                  className={`py-1 text-xs font-mono font-semibold rounded transition-colors ${
                    protocol === proto
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {proto}
                </button>
              ))}
            </div>
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="ppc-rail" className="block text-[11px] font-medium text-slate-600">
              {protocol === 'MPP' ? 'MPP Settlement Rail' : 'x402 Settlement Network'}
            </label>
            {protocol === 'MPP' ? (
              <select
                id="ppc-rail"
                value={mppRail}
                onChange={(e) => setMppRail(e.target.value as MppPaymentRail)}
                className="mt-1 w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {(Object.keys(MPP_RAIL_METADATA) as MppPaymentRail[]).map((railKey) => (
                  <option key={railKey} value={railKey}>
                    {MPP_RAIL_METADATA[railKey].label} ({MPP_RAIL_METADATA[railKey].asset})
                  </option>
                ))}
              </select>
            ) : (
              <select
                id="ppc-rail"
                value={x402Network}
                onChange={(e) => setX402Network(e.target.value as X402Network)}
                className="mt-1 w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {(Object.keys(X402_NETWORK_METADATA) as X402Network[]).map((netKey) => (
                  <option key={netKey} value={netKey}>
                    {X402_NETWORK_METADATA[netKey].label} ({X402_NETWORK_METADATA[netKey].asset})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="ppc-amount" className="block text-[11px] font-medium text-slate-600">
              Call Price (USD)
            </label>
            <input
              id="ppc-amount"
              type="number"
              step="0.001"
              min="0.001"
              max="25"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] font-mono text-slate-500">
            <span>
              Wire flow:{' '}
              {protocol === 'MPP'
                ? '402 WWW-Authenticate: Payment → Authorization: Payment → 200 Payment-Receipt'
                : '402 PAYMENT-REQUIRED → PAYMENT-SIGNATURE (EIP-3009) → 200 PAYMENT-RESPONSE'}
            </span>
            <span className="text-slate-400"> · </span>
            <span className="text-slate-700 tabular-nums">
              {Number(previewAtomic).toLocaleString()} {previewAsset} atomic
            </span>
          </div>

          <button
            type="submit"
            disabled={executing}
            data-testid="execute-pay-per-call-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 rounded-md transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {executing ? 'Negotiating HTTP 402...' : `Execute ${protocol} Call`}
          </button>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            data-testid="pay-per-call-feedback"
            className={`px-3.5 py-2.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-2 ${
              feedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <span className="font-medium">{feedback.message}</span>
            {feedback.detail && (
              <span className="font-mono text-[11px] opacity-80">{feedback.detail}</span>
            )}
          </div>
        )}
      </form>

      {/* Micropayment Receipts Ledger */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Micropayment Receipts Ledger</h3>
          <p className="text-xs text-slate-500">
            Click any settled call to inspect raw HTTP 402 challenge, signed credential, and settlement receipt headers
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter micropayment receipts by protocol"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
        >
          {(['ALL', 'MPP', 'x402'] as const).map((proto) => (
            <button
              key={proto}
              type="button"
              role="tab"
              aria-selected={protocolFilter === proto}
              onClick={() => setProtocolFilter(proto)}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                protocolFilter === proto
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {proto === 'ALL' ? `All (${micropayments.length})` : proto}
            </button>
          ))}
        </div>
      </div>

      {filteredReceipts.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          No micropayment receipts recorded for this protocol yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse" data-testid="micropayments-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Protocol &amp; Rail</th>
                <th className="py-2.5 px-4">Agent &amp; MCP Tool</th>
                <th className="py-2.5 px-4">Settlement Ref</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4 text-right">Latency</th>
                <th className="py-2.5 px-4 text-right">HTTP 402 Trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredReceipts.map((rec) => {
                const isExpanded = expandedReceiptId === rec.id;
                return (
                  <FragmentRow
                    key={rec.id}
                    receipt={rec}
                    expanded={isExpanded}
                    onToggle={() => setExpandedReceiptId(isExpanded ? null : rec.id)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function FragmentRow({
  receipt,
  expanded,
  onToggle,
}: {
  receipt: MicropaymentReceipt;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className="hover:bg-slate-50/70 transition-colors">
        <td className="py-3 px-4 whitespace-nowrap">
          <p
            className={`font-mono font-semibold ${
              receipt.protocol === 'MPP' ? 'text-blue-700' : 'text-emerald-700'
            }`}
          >
            {receipt.protocol}
          </p>
          <p className="text-[11px] font-mono text-slate-500 mt-0.5">{receipt.rail}</p>
        </td>
        <td className="py-3 px-4 max-w-[260px]">
          <p className="font-medium text-slate-900 truncate">{receipt.agentName}</p>
          <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
            {receipt.mcpServerSlug} / {receipt.toolName}
          </p>
        </td>
        <td className="py-3 px-4 max-w-[200px]">
          <p className="font-mono text-slate-800 truncate">{receipt.transactionRef}</p>
          <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
            {receipt.network} · {receipt.challengeId}
          </p>
        </td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
          <p className="font-semibold text-slate-900">${receipt.amountUsd.toFixed(4)}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {Number(receipt.atomicUnits).toLocaleString()} {receipt.asset}
          </p>
        </td>
        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
          {receipt.latencyMs}ms
        </td>
        <td className="py-3 px-4 text-right whitespace-nowrap">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded transition-colors"
          >
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {expanded ? 'Hide 402' : 'Inspect 402'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={6} className="px-5 py-4">
            <div className="space-y-3" data-testid={`receipt-headers-${receipt.id}`}>
              <p className="text-xs text-slate-700">{receipt.resultSummary}</p>
              <div className="bg-slate-950 text-slate-100 rounded-md p-4 font-mono text-[11px] space-y-2.5 overflow-x-auto leading-relaxed">
                <div>
                  <span className="text-amber-300 font-semibold">
                    1. HTTP {receipt.headers.challengeStatus} Payment Required
                  </span>
                  <p className="text-slate-300 break-all mt-0.5">
                    {receipt.headers.challengeHeaderName}: {receipt.headers.challengeHeaderValue}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-800">
                  <span className="text-blue-300 font-semibold">
                    2. Agent Signed Retry Credential
                  </span>
                  <p className="text-slate-300 break-all mt-0.5">
                    {receipt.headers.credentialHeaderName}: {receipt.headers.credentialHeaderValue}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-800">
                  <span className="text-emerald-300 font-semibold">
                    3. HTTP {receipt.headers.receiptStatus} Verified Settlement Receipt
                  </span>
                  <p className="text-slate-300 break-all mt-0.5">
                    {receipt.headers.receiptHeaderName}: {receipt.headers.receiptHeaderValue}
                  </p>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
