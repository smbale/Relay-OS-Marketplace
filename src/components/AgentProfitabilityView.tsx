import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import type {
  AgentListing,
  AgentVertical,
  DispatchTask,
  MicropaymentReceipt,
  SettlementRecord,
} from '../types/marketplace';
import {
  buildAgentProfitabilityAnalysis,
  type AgentProfitabilityRow,
  type ProfitabilityEfficiencyTier,
  type ProfitabilitySortKey,
} from '../engine/agentProfitability';

interface AgentProfitabilityViewProps {
  agents: AgentListing[];
  settlements: SettlementRecord[];
  tasks: DispatchTask[];
  micropayments: MicropaymentReceipt[];
  onInspectAgent: (agentId: string) => void;
  onDispatchVertical: (vertical: AgentVertical) => void;
}

type ChartBreakdownMode = 'unit' | 'aggregate';

const TIER_TEXT_COLOR: Record<ProfitabilityEfficiencyTier, string> = {
  'High Efficiency': 'text-emerald-700',
  Balanced: 'text-blue-700',
  'Compute Heavy': 'text-amber-700',
};

const SERIES_COLORS = {
  baseRate: '#1d4ed8', // Blue-700 (Primary Base Rate)
  computeCost: '#0f766e', // Teal-700 (Actual Compute Cost)
  platformFee: '#d97706', // Amber-600 (12% Relay Platform Fee)
} as const;

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: AgentProfitabilityRow;
  }>;
  mode: ChartBreakdownMode;
}

function ProfitabilityTooltip({ active, payload, mode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const isUnit = mode === 'unit';
  const baseVal = isUnit ? row.baseRateUsd : row.totalBaseSpendUsd;
  const computeVal = isUnit ? row.actualComputeCostUsd : row.totalComputeSpendUsd;
  const feeVal = isUnit ? row.platformFeeUsd : row.totalPlatformFeeSpendUsd;
  const totalVal = isUnit ? row.totalUnitCostUsd : row.totalGrossSpendUsd;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs max-w-[260px]">
      <p className="font-semibold text-slate-900">{row.agentName}</p>
      <p className="text-[11px] text-slate-500 mt-0.5">
        {row.provider} · {row.vertical}
      </p>

      <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: SERIES_COLORS.baseRate }}
            />
            Base Rate
          </span>
          <span className="font-medium text-slate-900">${baseVal.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: SERIES_COLORS.computeCost }}
            />
            Actual Compute
          </span>
          <span className="font-medium text-slate-900">${computeVal.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: SERIES_COLORS.platformFee }}
            />
            Platform Fee (12%)
          </span>
          <span className="font-medium text-slate-900">${feeVal.toFixed(2)}</span>
        </div>
      </div>

      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-4 text-[11px]">
        <span className="text-slate-600 font-medium">
          {isUnit ? 'All-In Unit Cost' : `Gross Spend (${row.observedSettlementCount} runs)`}
        </span>
        <span className="font-mono tabular-nums font-semibold text-slate-900">
          ${totalVal.toFixed(2)}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 text-[11px]">
        <span className="text-slate-500">Efficiency Score</span>
        <span className={`font-mono tabular-nums font-semibold ${TIER_TEXT_COLOR[row.efficiencyTier]}`}>
          {row.costEfficiencyScore}/100 · {row.efficiencyTier}
        </span>
      </div>
    </div>
  );
}

export function AgentProfitabilityView({
  agents,
  settlements,
  tasks,
  micropayments,
  onInspectAgent,
  onDispatchVertical,
}: AgentProfitabilityViewProps) {
  const [selectedVertical, setSelectedVertical] = useState<'all' | AgentVertical>('all');
  const [sortBy, setSortBy] = useState<ProfitabilitySortKey>('efficiency');
  const [chartMode, setChartMode] = useState<ChartBreakdownMode>('unit');

  const analysis = useMemo(
    () =>
      buildAgentProfitabilityAnalysis(agents, settlements, tasks, micropayments, {
        vertical: selectedVertical,
        sortBy,
      }),
    [agents, settlements, tasks, micropayments, selectedVertical, sortBy],
  );

  const chartData = useMemo(
    () =>
      analysis.rows.map((row) => ({
        ...row,
        chartBase: chartMode === 'unit' ? row.baseRateUsd : row.totalBaseSpendUsd,
        chartCompute:
          chartMode === 'unit' ? row.actualComputeCostUsd : row.totalComputeSpendUsd,
        chartFee:
          chartMode === 'unit' ? row.platformFeeUsd : row.totalPlatformFeeSpendUsd,
      })),
    [analysis.rows, chartMode],
  );

  const yAxisMax = useMemo(() => {
    if (chartData.length === 0) return 100;
    const peak = Math.max(
      ...chartData.map((d) => Math.max(d.chartBase, d.chartCompute, d.chartFee)),
    );
    return Math.max(20, Math.ceil((peak * 1.18) / 10) * 10);
  }, [chartData]);

  return (
    <div className="space-y-6" data-testid="agent-profitability-view">
      {/* Top 4-column Procurement Summary Strip */}
      <section
        aria-label="Agent profitability summary metrics"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Most Cost-Efficient Partner</p>
          <p
            className="mt-1.5 text-lg font-semibold text-slate-900 truncate"
            data-testid="profitability-top-partner"
          >
            {analysis.mostEfficientAgent ? analysis.mostEfficientAgent.shortName : 'None'}
          </p>
          <p className="mt-1 text-xs text-emerald-700 font-mono tabular-nums">
            {analysis.mostEfficientAgent
              ? `Score ${analysis.mostEfficientAgent.costEfficiencyScore}/100 · $${analysis.mostEfficientAgent.totalUnitCostUsd.toFixed(2)}/task`
              : 'No agents in scope'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Avg Base vs Compute</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="profitability-avg-compute-share"
          >
            ${analysis.avgBaseRateUsd.toFixed(2)}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / ${analysis.avgComputeCostUsd.toFixed(2)}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {analysis.avgComputeSharePct.toFixed(1)}% avg compute cost share
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Avg Platform Fee (12%)</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="profitability-avg-fee"
          >
            ${analysis.avgPlatformFeeUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            ${analysis.totalPlatformFeesUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            cumulative fees
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Procurement Spend</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="profitability-total-spend"
          >
            ${analysis.totalProcurementSpendUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Across {analysis.totalObservedSettlements} settled dispatches
          </p>
        </div>
      </section>

      {/* Comparative Recharts Breakdown Panel */}
      <section
        aria-label="Agent rate, compute cost, and platform fee comparison chart"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              Agent Cost Structure Breakdown
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Partner base rates vs actual compute costs (including 402 calls) and 12% platform fees
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Unit vs Aggregate Mode Toggle */}
            <div
              role="tablist"
              aria-label="Select profitability breakdown mode"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
            >
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'unit'}
                data-testid="profitability-mode-unit"
                onClick={() => setChartMode('unit')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'unit'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Per-Task ($)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'aggregate'}
                data-testid="profitability-mode-aggregate"
                onClick={() => setChartMode('aggregate')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'aggregate'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Aggregate Spend ($)
              </button>
            </div>

            {/* Vertical Filter */}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="sr-only">Filter by vertical</span>
              <select
                aria-label="Filter agents by vertical"
                data-testid="profitability-vertical-filter"
                value={selectedVertical}
                onChange={(e) =>
                  setSelectedVertical(e.target.value as 'all' | AgentVertical)
                }
                className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">All Verticals ({agents.length})</option>
                {analysis.availableVerticals.map((vertical) => (
                  <option key={vertical} value={vertical}>
                    {vertical}
                  </option>
                ))}
              </select>
            </label>

            {/* Sort Selector */}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="sr-only">Sort agent partners</span>
              <select
                aria-label="Sort agent partners"
                data-testid="profitability-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ProfitabilitySortKey)}
                className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="efficiency">Sort: Most Cost-Efficient</option>
                <option value="lowest-cost">Sort: Lowest All-In Cost</option>
                <option value="highest-margin">Sort: Highest Partner Margin</option>
                <option value="base-rate">Sort: Lowest Base Rate</option>
              </select>
            </label>
          </div>
        </div>

        {/* Inline Legend Strip */}
        <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: SERIES_COLORS.baseRate }}
              />
              Base Rate
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: SERIES_COLORS.computeCost }}
              />
              Actual Compute Cost
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: SERIES_COLORS.platformFee }}
              />
              Platform Fee (12%)
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {chartMode === 'unit'
              ? 'Values in USD per task dispatch'
              : 'Cumulative USD across observed settled dispatches'}
          </span>
        </div>

        {/* Recharts Grouped Bar Chart */}
        <div className="p-5" data-testid="profitability-chart-container">
          {chartData.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-slate-900">
                No agent partners match the selected vertical
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Switch back to All Verticals to compare full fleet cost efficiency.
              </p>
            </div>
          ) : (
            <div className="w-full h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
                  barGap={3}
                  barCategoryGap="20%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="axisLabel"
                    tick={{ fontSize: 10, fill: '#475569' }}
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                    interval={0}
                    height={28}
                  />
                  <YAxis
                    domain={[0, yAxisMax]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tickFormatter={(value: number) => `$${value}`}
                  />
                  <Tooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={<ProfitabilityTooltip mode={chartMode} />}
                  />
                  <Bar
                    dataKey="chartBase"
                    name="Base Rate"
                    fill={SERIES_COLORS.baseRate}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="chartCompute"
                    name="Actual Compute Cost"
                    fill={SERIES_COLORS.computeCost}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="chartFee"
                    name="Platform Fee (12%)"
                    fill={SERIES_COLORS.platformFee}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Procurement Partner Comparison Table */}
      <section
        aria-label="Agent partner profitability comparison table"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Procurement Partner Scorecard
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ranked by unit cost competitiveness, compute discipline, and SLA reliability
            </p>
          </div>
          <span
            className="text-xs font-mono tabular-nums text-slate-500"
            data-testid="profitability-partner-count"
          >
            {analysis.rows.length} {analysis.rows.length === 1 ? 'partner' : 'partners'} compared
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse" data-testid="profitability-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 pl-5 pr-3">Agent Partner</th>
                <th className="py-3 px-3 text-right">Base Rate</th>
                <th className="py-3 px-3 text-right">Actual Compute</th>
                <th className="py-3 px-3 text-right">Platform Fee</th>
                <th className="py-3 px-3 text-right">All-In / Task</th>
                <th className="py-3 px-3 text-right">Partner Margin</th>
                <th className="py-3 px-3">Efficiency</th>
                <th className="py-3 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {analysis.rows.map((row) => (
                <tr
                  key={row.agentId}
                  data-testid={`profitability-row-${row.agentId}`}
                  className="hover:bg-slate-50/70 transition-colors"
                >
                  <td className="py-3.5 pl-5 pr-3">
                    <div className="min-w-[160px]">
                      <p className="font-medium text-slate-900">{row.agentName}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {row.provider} · {row.vertical} · SLA{' '}
                        <span className="font-mono tabular-nums">
                          {row.slaCompliancePct.toFixed(1)}%
                        </span>
                      </p>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    ${row.baseRateUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    <div>${row.actualComputeCostUsd.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-400">
                      {row.computeSharePct.toFixed(1)}% share
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    ${row.platformFeeUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                    ${row.totalUnitCostUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    <div>${row.netPartnerMarginUsd.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-400">
                      {row.netMarginPct.toFixed(1)}% net
                    </div>
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {row.costEfficiencyScore}
                      <span className="text-slate-400 font-normal">/100</span>
                    </div>
                    <div className={`text-[11px] font-medium ${TIER_TEXT_COLOR[row.efficiencyTier]}`}>
                      {row.efficiencyTier}
                    </div>
                  </td>
                  <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectAgent(row.agentId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                      >
                        Inspect
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDispatchVertical(row.vertical)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 transition-colors whitespace-nowrap"
                      >
                        Dispatch
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
