import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SettlementRecord } from '../types/marketplace';
import {
  buildAgentPayoutLeaderboard,
  buildMonthlyPayoutRoiSeries,
  buildMonthlyRoiCsv,
  buildMonthlyRoiCsvFilename,
  summarizeMonthlyRoi,
  type MonthlyPayoutRoiPoint,
  type RoiWindowMonths,
  type VerticalScope,
} from '../engine/roiAnalytics';

interface MonthlyRoiChartProps {
  settlements: SettlementRecord[];
  organizationDomain?: string;
}

const VERTICAL_SCOPES: VerticalScope[] = [
  'All',
  'Compliance & Audit',
  'FinOps & Treasury',
  'Legal & Contracts',
  'Supply Chain',
  'Clinical & Life Sciences',
];

const formatUsd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatUsdTick = (value: number) => {
  if (value >= 1000) {
    return `$${(value / 1000).toFixed(1)}k`;
  }
  return `$${value}`;
};

interface RoiTooltipEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: MonthlyPayoutRoiPoint;
}

interface RoiTooltipProps {
  active?: boolean;
  label?: string;
  payload?: RoiTooltipEntry[];
}

function MonthlyRoiTooltip({ active, label, payload }: RoiTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs min-w-[220px]">
      <div className="flex items-center justify-between gap-4 pb-1.5 mb-1.5 border-b border-slate-100">
        <span className="font-semibold text-slate-900">{label}</span>
        <span className="font-mono tabular-nums text-slate-500">
          {point.successfulTasks}/{point.totalFinalizedTasks} SLA passed
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-blue-700 shrink-0" aria-hidden="true" />
            Agent Payouts (88%)
          </span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {formatUsd(point.providerPayoutUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-emerald-600 shrink-0" aria-hidden="true" />
            Task Success Rate
          </span>
          <span className="font-mono tabular-nums font-semibold text-emerald-700">
            {point.taskSuccessRatePct.toFixed(1)}%
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-300 shrink-0" aria-hidden="true" />
            Refunded Escrow
          </span>
          <span className="font-mono tabular-nums text-slate-700">
            {formatUsd(point.refundedUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-slate-100">
          <span className="text-slate-500">Avg Payout / Task</span>
          <span className="font-mono tabular-nums text-slate-900">
            {formatUsd(point.avgPayoutPerTaskUsd)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function MonthlyRoiChart({ settlements, organizationDomain }: MonthlyRoiChartProps) {
  const [windowMonths, setWindowMonths] = useState<RoiWindowMonths>(6);
  const [verticalScope, setVerticalScope] = useState<VerticalScope>('All');
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const series = useMemo(
    () => buildMonthlyPayoutRoiSeries(settlements, windowMonths, verticalScope),
    [settlements, windowMonths, verticalScope],
  );

  const summary = useMemo(() => summarizeMonthlyRoi(series), [series]);

  const leaderboard = useMemo(
    () => buildAgentPayoutLeaderboard(settlements, windowMonths, verticalScope),
    [settlements, windowMonths, verticalScope],
  );

  const hasFinalizedData = summary.totalFinalizedTasks > 0;

  const handleExportRoiCsv = () => {
    if (!hasFinalizedData) return;
    const csv = buildMonthlyRoiCsv(series, summary, {
      windowMonths,
      verticalScope,
    });
    const filename = buildMonthlyRoiCsvFilename(verticalScope, windowMonths, organizationDomain);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    const scopeText = verticalScope === 'All' ? 'All Verticals' : verticalScope;
    setExportFeedback(
      `Exported ${series.length} monthly ROI rows (${scopeText} · ${windowMonths}M) to ${filename}`,
    );
  };

  return (
    <section
      aria-label="Monthly agent payout trends and task success rates"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      data-testid="monthly-roi-chart"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Monthly Agent Payout Trends &amp; Task Success Rate
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track enterprise ROI across monthly AI agent disbursements, SLA completion reliability,
            and escrow refund protection
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="sr-only" htmlFor="roi-vertical-filter">
            Filter ROI chart by vertical
          </label>
          <select
            id="roi-vertical-filter"
            data-testid="roi-vertical-select"
            value={verticalScope}
            onChange={(e) => {
              setVerticalScope(e.target.value as VerticalScope);
              setExportFeedback(null);
            }}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {VERTICAL_SCOPES.map((scope) => (
              <option key={scope} value={scope}>
                {scope === 'All' ? 'All Verticals' : scope}
              </option>
            ))}
          </select>

          <div
            role="tablist"
            aria-label="Select monthly ROI window"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { value: 3, label: '3M' },
                { value: 6, label: '6M' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={windowMonths === opt.value}
                onClick={() => {
                  setWindowMonths(opt.value);
                  setExportFeedback(null);
                }}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded whitespace-nowrap transition-colors ${
                  windowMonths === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportRoiCsv}
            disabled={!hasFinalizedData}
            data-testid="export-monthly-roi-csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export ROI CSV
          </button>
        </div>
      </div>

      {exportFeedback && (
        <div
          className="px-5 py-2 bg-slate-50 border-b border-slate-200 text-xs text-emerald-700"
          role="status"
          data-testid="roi-export-feedback"
        >
          {exportFeedback}
        </div>
      )}

      {/* Inline Enterprise ROI Telemetry Strip */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span>
            <span className="text-slate-500">Agent Payouts ({windowMonths}M): </span>
            <strong
              className="font-mono tabular-nums text-slate-900"
              data-testid="roi-total-payouts"
            >
              {formatUsd(summary.totalAgentPayoutsUsd)}
            </strong>
            {summary.payoutMoMGrowthPct !== null && (
              <span
                className={`ml-1.5 font-mono tabular-nums text-[11px] font-medium ${
                  summary.payoutMoMGrowthPct >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {summary.payoutMoMGrowthPct >= 0 ? '+' : ''}
                {summary.payoutMoMGrowthPct.toFixed(1)}% MoM
              </span>
            )}
          </span>

          <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
            ·
          </span>

          <span>
            <span className="text-slate-500">Task Success Rate: </span>
            <strong
              className={`font-mono tabular-nums ${
                summary.overallSuccessRatePct >= 95 ? 'text-emerald-700' : 'text-amber-700'
              }`}
              data-testid="roi-success-rate"
            >
              {summary.overallSuccessRatePct.toFixed(1)}%
            </strong>
            <span className="ml-1 font-mono tabular-nums text-[11px] text-slate-500">
              ({summary.successfulTasks}/{summary.totalFinalizedTasks})
            </span>
          </span>

          <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
            ·
          </span>

          <span>
            <span className="text-slate-500">Est. Enterprise ROI: </span>
            <strong
              className="font-mono tabular-nums text-blue-700"
              data-testid="roi-multiple"
            >
              {summary.estimatedRoiMultiple.toFixed(1)}x
            </strong>
          </span>

          <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
            ·
          </span>

          <span>
            <span className="text-slate-500">Escrow Protected: </span>
            <strong className="font-mono tabular-nums text-slate-900">
              {formatUsd(summary.refundedEscrowProtectedUsd)}
            </strong>
          </span>
        </div>

        {/* Inline Chart Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 shrink-0" aria-hidden="true" />
            Agent Payouts (USD)
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 shrink-0" aria-hidden="true" />
            Refunded Escrow
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-3 h-0.5 bg-emerald-600 shrink-0" aria-hidden="true" />
            Success Rate (%)
          </span>
        </div>
      </div>

      {/* Main 12-Col Grid: 8 cols Dual-Axis ComposedChart + 4 cols Agent Payout & Reliability Leaderboard */}
      {!hasFinalizedData ? (
        <div className="p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900">
            No finalized settlements for {verticalScope} in this {windowMonths}-month window
          </p>
          <p className="text-xs text-slate-500">
            Complete or refund dispatches to measure agent payout velocity and SLA reliability.
          </p>
          {verticalScope !== 'All' && (
            <button
              type="button"
              onClick={() => setVerticalScope('All')}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
            >
              Reset to All Verticals
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left: Monthly Payout & Task Success Rate Dual-Axis Chart */}
          <div className="lg:col-span-8 p-5">
            <div className="h-[290px] w-full" data-testid="monthly-roi-composed-chart">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 12, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="payout"
                    tickFormatter={formatUsdTick}
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={50}
                  />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickFormatter={(v: number) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#059669', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip content={<MonthlyRoiTooltip />} />
                  <ReferenceLine
                    yAxisId="rate"
                    y={95}
                    stroke="#059669"
                    strokeDasharray="4 4"
                    strokeOpacity={0.45}
                  />
                  <Bar
                    yAxisId="payout"
                    dataKey="providerPayoutUsd"
                    name="Agent Payouts (88%)"
                    stackId="monthlyFlow"
                    fill="#1d4ed8"
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="payout"
                    dataKey="refundedUsd"
                    name="Refunded Escrow"
                    stackId="monthlyFlow"
                    fill="#cbd5e1"
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="taskSuccessRatePct"
                    name="Task Success Rate"
                    stroke="#059669"
                    strokeWidth={2.25}
                    dot={{ r: 3.5, fill: '#059669', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5.5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Dashed green reference line marks the 95.0% enterprise SLA reliability benchmark.
              Estimated ROI compares settled agent spend against benchmark internal audit and
              counsel costs.
            </p>
          </div>

          {/* Right: Agent Payout & Reliability Breakdown */}
          <div className="lg:col-span-4 p-5 flex flex-col justify-between">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                Agent Payout &amp; Reliability ({windowMonths}M)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Realized 88% operator earnings and SLA task pass rate
              </p>

              <ul
                className="mt-4 divide-y divide-slate-100"
                data-testid="roi-agent-leaderboard"
              >
                {leaderboard.slice(0, 5).map((agent) => (
                  <li key={agent.agentName} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{agent.agentName}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {agent.vertical} · {agent.settledTasks} settled
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {formatUsd(agent.totalPayoutUsd)}
                        </p>
                        <p
                          className={`text-[11px] font-medium ${
                            agent.successRatePct >= 95 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {agent.successRatePct.toFixed(1)}% pass
                        </p>
                      </div>
                    </div>

                    <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          agent.successRatePct >= 95 ? 'bg-emerald-600' : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, agent.successRatePct))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
              <span>Est. Value Delivered</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatUsd(summary.estimatedEnterpriseValueUsd)}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
