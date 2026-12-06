import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import type {
  AgentListing,
  AgentVertical,
  CandidateQuote,
  ComplianceStandard,
  DispatchRequestInput,
  McpServer,
  SlaTier,
} from '../types/marketplace';
import {
  calculateEstimatedDispatchCost,
  calculateSurgeMultiplier,
  rankAgentCandidates,
  validateDispatchRequest,
} from '../engine/dispatch';

interface RequestDispatchModalProps {
  open: boolean;
  agents: AgentListing[];
  mcpServers: McpServer[];
  initialVertical?: AgentVertical;
  stripeConfigured?: boolean;
  onClose: () => void;
  onDispatch: (request: DispatchRequestInput, quote: CandidateQuote) => Promise<void> | void;
}

const VERTICALS: AgentVertical[] = [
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

const DEFAULT_MCP_BY_VERTICAL: Record<AgentVertical, string[]> = {
  'Compliance & Audit': ['mcp-sec-edgar', 'mcp-postgres-ro'],
  'FinOps & Treasury': ['mcp-aws-cost', 'mcp-stripe-ledger'],
  'Legal & Contracts': ['mcp-clm-vault'],
  'Supply Chain': ['mcp-customs-edi'],
  'Clinical & Life Sciences': ['mcp-fhir-r4'],
};

export function RequestDispatchModal({
  open,
  agents,
  mcpServers,
  initialVertical = 'Compliance & Audit',
  stripeConfigured = false,
  onClose,
  onDispatch,
}: RequestDispatchModalProps) {
  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [vertical, setVertical] = useState<AgentVertical>(initialVertical);
  const [slaTier, setSlaTier] = useState<SlaTier>('priority');
  const [maxBudgetUsd, setMaxBudgetUsd] = useState<string>('180');
  const [requiredCompliance, setRequiredCompliance] = useState<ComplianceStandard[]>([
    'SOC2-Type2',
  ]);
  const [requiredMcpServerIds, setRequiredMcpServerIds] = useState<string[]>(
    DEFAULT_MCP_BY_VERTICAL[initialVertical],
  );
  const [requireHumanApproval, setRequireHumanApproval] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [dispatchingAgentId, setDispatchingAgentId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setVertical(initialVertical);
      setRequiredMcpServerIds(DEFAULT_MCP_BY_VERTICAL[initialVertical]);
      setSelectedAgentId('');
      setErrors({});
    }
  }, [open, initialVertical]);

  const requestInput: DispatchRequestInput = useMemo(
    () => ({
      title,
      objective,
      vertical,
      requiredMcpServerIds,
      requiredCompliance,
      slaTier,
      maxBudgetUsd: Number(maxBudgetUsd) || 0,
      requireHumanApproval,
    }),
    [
      title,
      objective,
      vertical,
      requiredMcpServerIds,
      requiredCompliance,
      slaTier,
      maxBudgetUsd,
      requireHumanApproval,
    ],
  );

  const surgeMultiplier = useMemo(
    () => calculateSurgeMultiplier(agents, vertical),
    [agents, vertical],
  );

  const quotes = useMemo(
    () => rankAgentCandidates(agents, requestInput, mcpServers),
    [agents, requestInput, mcpServers],
  );

  // Resolve active selected quote: prefer explicit user choice if still present,
  // otherwise pick the top eligible quote (or top vertical quote for previewing why it's ineligible)
  const selectedQuote = useMemo(() => {
    const explicit = quotes.find((q) => q.agent.id === selectedAgentId);
    if (explicit) return explicit;
    return (
      quotes.find((q) => q.eligible) ??
      quotes.find((q) => q.agent.vertical === vertical) ??
      quotes[0] ??
      null
    );
  }, [quotes, selectedAgentId, vertical]);

  const costPreview = useMemo(() => {
    if (!selectedQuote) return null;
    return calculateEstimatedDispatchCost(
      selectedQuote.agent,
      slaTier,
      surgeMultiplier,
      requestInput.maxBudgetUsd,
    );
  }, [selectedQuote, slaTier, surgeMultiplier, requestInput.maxBudgetUsd]);

  if (!open) return null;

  const toggleCompliance = (std: ComplianceStandard) => {
    setRequiredCompliance((prev) =>
      prev.includes(std) ? prev.filter((item) => item !== std) : [...prev, std],
    );
  };

  const toggleMcpServer = (serverId: string) => {
    setRequiredMcpServerIds((prev) =>
      prev.includes(serverId) ? prev.filter((id) => id !== serverId) : [...prev, serverId],
    );
  };

  const handleDispatchClick = async (quote: CandidateQuote) => {
    const validation = validateDispatchRequest(requestInput);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setDispatchingAgentId(quote.agent.id);
    try {
      await onDispatch(requestInput, quote);
      setTitle('');
      setObjective('');
      onClose();
    } finally {
      setDispatchingAgentId(null);
    }
  };

  const applyVerticalPreset = (nextVertical: AgentVertical) => {
    setVertical(nextVertical);
    setSelectedAgentId('');
    const defaultMcpByVertical: Record<AgentVertical, string[]> = {
      'Compliance & Audit': ['mcp-sec-edgar', 'mcp-postgres-ro'],
      'FinOps & Treasury': ['mcp-aws-cost', 'mcp-stripe-ledger'],
      'Legal & Contracts': ['mcp-clm-vault'],
      'Supply Chain': ['mcp-customs-edi'],
      'Clinical & Life Sciences': ['mcp-fhir-r4'],
    };
    setRequiredMcpServerIds(defaultMcpByVertical[nextVertical]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-dispatch-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="request-dispatch-title" className="text-lg font-semibold text-slate-900">
              Request Specialist AI Agent
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Define task requirements, bind enterprise MCP servers, and dispatch a verified A2A agent
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request agent dialog"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-column body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-y-auto lg:overflow-hidden flex-1 min-h-0">
          {/* Left: Task Specification Form */}
          <div className="lg:col-span-6 p-6 space-y-4 lg:overflow-y-auto">
            <div>
              <label htmlFor="dispatch-title" className="block text-xs font-medium text-slate-700">
                Task Title
              </label>
              <input
                id="dispatch-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors((prev) => ({ ...prev, title: '' }));
                }}
                placeholder="e.g., Q4 Vendor SOC2 Evidence Gap Audit"
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              {errors.title && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.title}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="dispatch-objective"
                className="block text-xs font-medium text-slate-700"
              >
                Execution Objective &amp; Output Contract
              </label>
              <textarea
                id="dispatch-objective"
                rows={3}
                value={objective}
                onChange={(e) => {
                  setObjective(e.target.value);
                  if (errors.objective) setErrors((prev) => ({ ...prev, objective: '' }));
                }}
                placeholder="Describe required deliverables, acceptance criteria, and constraints..."
                className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              {errors.objective && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.objective}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="dispatch-vertical"
                  className="block text-xs font-medium text-slate-700"
                >
                  Target Vertical
                </label>
                <select
                  id="dispatch-vertical"
                  value={vertical}
                  onChange={(e) => applyVerticalPreset(e.target.value as AgentVertical)}
                  className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {VERTICALS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="dispatch-budget"
                  className="block text-xs font-medium text-slate-700"
                >
                  Escrow Budget Cap (USD)
                </label>
                <input
                  id="dispatch-budget"
                  type="number"
                  min={20}
                  step={10}
                  value={maxBudgetUsd}
                  onChange={(e) => setMaxBudgetUsd(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {errors.maxBudgetUsd && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    {errors.maxBudgetUsd}
                  </p>
                )}
              </div>
            </div>

            {/* SLA Tier Segmented Control */}
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                SLA Priority Tier
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'standard', label: 'Standard 1.0x' },
                    { id: 'priority', label: 'Priority 1.25x' },
                    { id: 'mission-critical', label: 'Critical 1.55x' },
                  ] as const
                ).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    data-testid={`sla-tier-${tier.id}`}
                    onClick={() => setSlaTier(tier.id)}
                    className={`px-2 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                      slaTier === tier.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>

            {/* MCP Server Bindings */}
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                Required MCP Tool Servers
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {mcpServers.map((srv) => {
                  const checked = requiredMcpServerIds.includes(srv.id);
                  return (
                    <label
                      key={srv.id}
                      className={`flex items-center gap-2 px-3 py-2 text-xs rounded-md border cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-600 bg-blue-50/40 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMcpServer(srv.id)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span className="font-mono truncate">{srv.slug}</span>
                      {srv.status === 'disconnected' && (
                        <span className="ml-auto text-red-700 text-[11px] shrink-0">Offline</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Compliance Clearances */}
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                Required Compliance Clearances
              </span>
              <div className="flex flex-wrap gap-3">
                {COMPLIANCE_OPTIONS.map((std) => (
                  <label key={std} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requiredCompliance.includes(std)}
                      onChange={() => toggleCompliance(std)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>{std}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* HITL Gate Toggle */}
            <label className="flex items-start gap-2.5 pt-2 border-t border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={requireHumanApproval}
                onChange={(e) => setRequireHumanApproval(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                <strong className="font-medium text-slate-900">
                  Enforce Human-in-the-Loop (A2A input-required)
                </strong>
                <br />
                Pause before mutating MCP tool calls for explicit operator payload approval.
              </span>
            </label>
          </div>

          {/* Right: Live Uber-like Matching & Surge Pricing Quotes */}
          <div className="lg:col-span-6 bg-slate-50/70 flex flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="px-6 pt-5 pb-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Matched AI Agent Quotes
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live dispatch pricing for {vertical}
                </p>
              </div>
              <div className="text-right">
                <p
                  className={`text-xs font-mono font-semibold tabular-nums ${
                    surgeMultiplier > 1.1 ? 'text-amber-700' : 'text-slate-700'
                  }`}
                >
                  {surgeMultiplier.toFixed(2)}x Demand Multiplier
                </p>
                <p className="text-[11px] text-slate-500">Dynamic fleet utilization</p>
              </div>
            </div>

            <ul
              className="divide-y divide-slate-200 px-6 py-2 flex-1 lg:overflow-y-auto lg:min-h-0"
              data-testid="candidate-quotes"
            >
              {quotes.map((quote) => {
                const isSelected = selectedQuote?.agent.id === quote.agent.id;
                return (
                  <li key={quote.agent.id} className="py-2 first:pt-2">
                    <button
                      type="button"
                      data-testid={`select-agent-${quote.agent.id}`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedAgentId(quote.agent.id)}
                      className={`w-full text-left p-3 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        isSelected
                          ? 'bg-white border-blue-600 shadow-2xs'
                          : 'bg-transparent border-transparent hover:bg-white/80 hover:border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-medium text-slate-800">{quote.agent.provider}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">Match {quote.matchScore}%</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              ETA ~{quote.estimatedDurationSec}s
                            </span>
                            {isSelected && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                  Selected
                                </span>
                              </>
                            )}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-900">
                            {quote.agent.name}
                          </p>
                          <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                            {quote.agent.summary}
                          </p>
                          <p className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                            Rate ${quote.agent.baseTaskRateUsd} + ${quote.agent.estimatedComputeUsd}{' '}
                            compute · SLA {quote.agent.slaCompliancePct.toFixed(1)}% · Load{' '}
                            {quote.agent.activeJobs}/{quote.agent.maxConcurrency}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-base font-semibold text-slate-900 font-mono tabular-nums">
                            ${quote.quotedTotalUsd.toFixed(2)}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {quote.eligible ? 'Eligible' : 'Unavailable'}
                          </p>
                          {!quote.eligible && quote.ineligibleReason && (
                            <p className="mt-1 text-[11px] font-medium text-amber-800 max-w-[144px] text-right">
                              {quote.ineligibleReason}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Estimated Cost Preview Summary before Dispatch */}
            {selectedQuote && costPreview && (
              <section
                aria-label="Estimated cost summary"
                data-testid="estimated-cost-preview"
                className="px-6 py-4 border-t border-slate-200 bg-white shrink-0 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-slate-900">Estimated Cost</h4>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {costPreview.agentName} · {costPreview.provider}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      data-testid="estimated-cost-total"
                      className="text-xl font-bold text-slate-900 font-mono tabular-nums leading-none"
                    >
                      ${costPreview.totalEstimatedUsd.toFixed(2)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {stripeConfigured ? 'Stripe escrow hold (USD)' : 'Total estimated USD'}
                    </p>
                  </div>
                </div>

                {/* Itemized Rate × SLA × Surge Breakdown */}
                <dl className="space-y-1.5 pt-2.5 border-t border-slate-100 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-600">
                      Agent Rate{' '}
                      <span className="text-slate-400 font-mono tabular-nums">
                        (${costPreview.baseTaskRateUsd.toFixed(2)} base + $
                        {costPreview.estimatedComputeUsd.toFixed(2)} compute)
                      </span>
                    </dt>
                    <dd
                      data-testid="estimated-cost-base"
                      className="font-mono tabular-nums font-medium text-slate-800 shrink-0"
                    >
                      ${costPreview.baseSubtotalUsd.toFixed(2)}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-600">
                      SLA Tier Multiplier{' '}
                      <span className="text-slate-400 font-mono tabular-nums">
                        ({costPreview.slaTierLabel} · {costPreview.slaMultiplier.toFixed(2)}x)
                      </span>
                    </dt>
                    <dd
                      data-testid="estimated-cost-sla"
                      className="font-mono tabular-nums font-medium text-slate-800 shrink-0"
                    >
                      {costPreview.slaPremiumUsd > 0
                        ? `+$${costPreview.slaPremiumUsd.toFixed(2)}`
                        : '$0.00'}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-600">
                      Surge Pricing{' '}
                      <span
                        className={`font-mono tabular-nums ${
                          costPreview.surgeMultiplier > 1.0 ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        ({costPreview.surgeMultiplier.toFixed(2)}x{' '}
                        {costPreview.surgeMultiplier > 1.0 ? 'demand surge' : 'base demand'})
                      </span>
                    </dt>
                    <dd
                      data-testid="estimated-cost-surge"
                      className={`font-mono tabular-nums font-medium shrink-0 ${
                        costPreview.surgeDeltaUsd > 0 ? 'text-amber-700' : 'text-slate-800'
                      }`}
                    >
                      {costPreview.surgeDeltaUsd > 0
                        ? `+$${costPreview.surgeDeltaUsd.toFixed(2)}`
                        : '$0.00'}
                    </dd>
                  </div>
                </dl>

                {/* Escrow Split & Budget Cap Status */}
                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                  <span>
                    Escrow split: ${costPreview.providerPayoutUsd.toFixed(2)} provider (88%) · $
                    {costPreview.platformFeeUsd.toFixed(2)} platform (12%)
                  </span>
                  <span
                    data-testid="estimated-cost-budget-status"
                    className={
                      costPreview.withinBudget
                        ? 'text-emerald-700 font-medium'
                        : 'text-red-700 font-semibold'
                    }
                  >
                    {costPreview.withinBudget
                      ? `Within $${costPreview.maxBudgetUsd.toFixed(0)} cap ($${costPreview.budgetDeltaUsd.toFixed(2)} left)`
                      : `Exceeds cap by $${Math.abs(costPreview.budgetDeltaUsd).toFixed(2)}`}
                  </span>
                </div>

                {!selectedQuote.eligible && selectedQuote.ineligibleReason && (
                  <div
                    role="status"
                    className="p-2.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-xs text-amber-900"
                  >
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      Cannot dispatch {selectedQuote.agent.name}: {selectedQuote.ineligibleReason}.
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  data-testid="confirm-dispatch-btn"
                  disabled={!selectedQuote.eligible || dispatchingAgentId !== null}
                  onClick={() => void handleDispatchClick(selectedQuote)}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-500 rounded-md transition-colors truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
                >
                  {dispatchingAgentId === selectedQuote.agent.id
                    ? 'Authorizing Escrow & Dispatching...'
                    : stripeConfigured
                      ? `Authorize & Dispatch · $${costPreview.totalEstimatedUsd.toFixed(2)}`
                      : `Dispatch Agent · $${costPreview.totalEstimatedUsd.toFixed(2)}`}
                </button>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
