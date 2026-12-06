import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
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
  SettlementRecord,
} from '../types/marketplace';
import {
  buildTaskPerformanceDashboard,
  type AgentEfficiencySortKey,
  type AgentPerformanceRow,
  type PerformanceTimeframe,
  type PerformanceTrendBucket,
  type SlaAdherenceStatus,
} from '../engine/taskPerformanceMetrics';
import { formatCompletionDuration } from '../engine/taskPerformance';

interface TaskPerformanceMetricsViewProps {
  tasks: DispatchTask[];
  settlements: SettlementRecord[];
  agents: AgentListing[];
  onInspectAgent: (agentId: string) => void;
  onDispatchVertical: (vertical: AgentVertical) => void;
}

const SLA_STATUS_TEXT_COLOR: Record<SlaAdherenceStatus, string> = {
  'Exceeds SLA': 'text-emerald-700',
  'Within Target': 'text-blue-700',
  'Below SLA': 'text-red-700',
};

const SLA_BAR_COLOR: Record<SlaAdherenceStatus, string> = {
  'Exceeds SLA': '#0f766e', // Teal-700
  'Within Target': '#1d4ed8', // Blue-700
  'Below SLA': '#dc2626', // Red-600
};

const CHART_COLORS = {
  durationBar: '#1d4ed8', // Blue-700
  successLine: '#0f766e', // Teal-700
  slaLine: '#d97706', // Amber-600
  slaTarget: '#d97706', // Amber-600 dashed target
} as const;

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: PerformanceTrendBucket;
  }>;
}

function TrendChartTooltip({ active, payload }: TrendTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const bucket = payload[0]?.payload;
  if (!bucket) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs max-w-[240px]">
      <p className="font-semibold text-slate-900">{bucket.label}</p>
      <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
        {bucket.totalTasks} finalized · {bucket.succeededTasks} succeeded ·{' '}
        {bucket.failedTasks} failed
      </p>

      <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Avg Duration</span>
          <span className="font-medium text-blue-700">
            {formatCompletionDuration(bucket.avgDurationSec)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Success Rate</span>
          <span className="font-medium text-teal-700">
            {bucket.successRatePct.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">SLA Adherence</span>
          <span className="font-medium text-amber-700">
            {bucket.slaAdherencePct.toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

interface SlaTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: AgentPerformanceRow;
  }>;
}

function SlaChartTooltip({ active, payload }: SlaTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs max-w-[250px]">
      <p className="font-semibold text-slate-900">{row.agentName}</p>
      <p className="text-[11px] text-slate-500 mt-0.5">
        {row.provider} · {row.vertical}
      </p>

      <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">SLA Adherence</span>
          <span className={`font-semibold ${SLA_STATUS_TEXT_COLOR[row.slaStatus]}`}>
            {row.slaAdherencePct.toFixed(1)}% ({row.slaStatus})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Success Rate</span>
          <span className="font-medium text-slate-900">
            {row.successRatePct.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Avg Duration</span>
          <span className="font-medium text-slate-900">{row.avgDurationFormatted}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Window Volume</span>
          <span className="font-medium text-slate-700">
            {row.hasWindowActivity
              ? `${row.finalizedTasks} dispatches`
              : 'Baseline SLA only'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function TaskPerformanceMetricsView({
  tasks,
  settlements,
  agents,
  onInspectAgent,
  onDispatchVertical,
}: TaskPerformanceMetricsViewProps) {
  const [timeframe, setTimeframe] = useState<PerformanceTimeframe>('all');
  const [selectedVertical, setSelectedVertical] = useState<'all' | AgentVertical>('all');
  const [sortBy, setSortBy] = useState<AgentEfficiencySortKey>('sla');

  const dashboard = useMemo(
    () =>
      buildTaskPerformanceDashboard(tasks, settlements, agents, {
        timeframe,
        vertical: selectedVertical,
        sortBy,
      }),
    [tasks, settlements, agents, timeframe, selectedVertical, sortBy],
  );

  const durationYAxisMax = useMemo(() => {
    if (dashboard.trendSeries.length === 0) return 60;
    const peak = Math.max(...dashboard.trendSeries.map((b) => b.avgDurationSec));
    return Math.max(40, Math.ceil((peak * 1.25) / 10) * 10);
  }, [dashboard.trendSeries]);

  return (
    <div className="space-y-6" data-testid="task-performance-metrics-view">
      {/* Scope & Timeframe Control Header */}
      <section
        aria-label="Performance metrics filter controls"
        className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
      >
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Operations Efficiency &amp; SLA Telemetry
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track task completion duration, success rate trajectories, and verified SLA adherence across the agent fleet
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Timeframe Selector */}
          <div
            role="tablist"
            aria-label="Select performance metrics timeframe"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: '30d', label: '30D' },
                { id: '90d', label: '90D' },
                { id: 'all', label: 'All (6M)' },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={timeframe === option.id}
                data-testid={`perf-timeframe-${option.id}`}
                onClick={() => setTimeframe(option.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  timeframe === option.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {/* Vertical Filter */}
          <select
            aria-label="Filter performance metrics by vertical"
            data-testid="perf-vertical-filter"
            value={selectedVertical}
            onChange={(e) =>
              setSelectedVertical(e.target.value as 'all' | AgentVertical)
            }
            className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Verticals</option>
            {dashboard.availableVerticals.map((vertical) => (
              <option key={vertical} value={vertical}>
                {vertical}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Top 4-Column Operations KPI Strip */}
      <section
        aria-label="Task performance summary KPIs"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Avg Task Duration</p>
          <p
            data-testid="perf-kpi-avg-duration"
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
          >
            {dashboard.avgDurationFormatted}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            P95 duration: {dashboard.p95DurationFormatted}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Task Success Rate</p>
          <p
            data-testid="perf-kpi-success-rate"
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              dashboard.successRatePct === null
                ? 'text-slate-900'
                : dashboard.successRatePct >= 95
                  ? 'text-emerald-700'
                  : dashboard.successRatePct >= 88
                    ? 'text-amber-700'
                    : 'text-red-700'
            }`}
          >
            {dashboard.successRatePct !== null
              ? `${dashboard.successRatePct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {dashboard.succeededCount} succeeded · {dashboard.failedOrRefundedCount} failed
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">SLA Adherence</p>
          <p
            data-testid="perf-kpi-sla-adherence"
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              dashboard.slaAdherencePct === null
                ? 'text-slate-900'
                : dashboard.slaAdherencePct >= dashboard.slaTargetPct
                  ? 'text-emerald-700'
                  : 'text-red-700'
            }`}
          >
            {dashboard.slaAdherencePct !== null
              ? `${dashboard.slaAdherencePct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Target {dashboard.slaTargetPct}% · {dashboard.slaBreachCount}{' '}
            {dashboard.slaBreachCount === 1 ? 'breach' : 'breaches'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Finalized Dispatches</p>
          <p
            data-testid="perf-kpi-finalized"
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
          >
            {dashboard.finalizedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {dashboard.inProgressCount} active in-flight
          </p>
        </div>
      </section>

      {/* Main 2-Chart Operations Analytics Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Task Duration & Success Rate Trend (ComposedChart) */}
        <section
          aria-label="Task duration and success rate trends chart"
          className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
        >
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Task Duration &amp; Success Rate Trends
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Average completion time (seconds) against finalized success rate and SLA verification over time
            </p>
          </div>

          <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: CHART_COLORS.durationBar }}
                />
                Avg Duration (s)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-3 h-0.5 shrink-0"
                  style={{ backgroundColor: CHART_COLORS.successLine }}
                />
                Success Rate (%)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="w-3 h-0.5 border-t border-dashed border-amber-600 shrink-0" />
                SLA Adherence (%)
              </span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {timeframe === '30d'
                ? 'Weekly buckets'
                : timeframe === '90d'
                  ? 'Last 90 days'
                  : '6-month history'}
            </span>
          </div>

          <div className="p-5 flex-1" data-testid="perf-trend-chart-container">
            {dashboard.trendSeries.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-slate-900">
                  No finalized tasks in this window
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Expand the timeframe or switch verticals to inspect duration and success trends.
                </p>
              </div>
            ) : (
              <div className="w-full h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={dashboard.trendSeries}
                    margin={{ top: 10, right: 8, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e2e8f0"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={{ stroke: '#cbd5e1' }}
                    />
                    <YAxis
                      yAxisId="duration"
                      orientation="left"
                      domain={[0, durationYAxisMax]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                      tickFormatter={(v: number) => `${v}s`}
                    />
                    <YAxis
                      yAxisId="rate"
                      orientation="right"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                      tickFormatter={(v: number) => `${v}%`}
                    />
                    <Tooltip
                      cursor={{ fill: '#f8fafc' }}
                      content={<TrendChartTooltip />}
                    />
                    <Bar
                      yAxisId="duration"
                      dataKey="avgDurationSec"
                      name="Avg Duration (s)"
                      fill={CHART_COLORS.durationBar}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="successRatePct"
                      name="Success Rate (%)"
                      stroke={CHART_COLORS.successLine}
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: CHART_COLORS.successLine, strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="slaAdherencePct"
                      name="SLA Adherence (%)"
                      stroke={CHART_COLORS.slaLine}
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      dot={{ r: 3, fill: CHART_COLORS.slaLine, strokeWidth: 0 }}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        {/* Right: SLA Adherence by Agent Partner (Horizontal BarChart) */}
        <section
          aria-label="SLA adherence by agent partner chart"
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
        >
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              SLA Adherence by Agent Partner
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified SLA compliance against the enterprise {dashboard.slaTargetPct}% minimum threshold
            </p>
          </div>

          <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: SLA_BAR_COLOR['Exceeds SLA'] }}
                />
                Exceeds SLA
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: SLA_BAR_COLOR['Within Target'] }}
                />
                Within Target
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="w-3 h-0.5 border-t border-dashed border-amber-600 shrink-0" />
                {dashboard.slaTargetPct}% Target
              </span>
            </div>
          </div>

          <div className="p-5 flex-1" data-testid="perf-sla-chart-container">
            {dashboard.agentRows.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-slate-900">
                  No agents in selected vertical
                </p>
              </div>
            ) : (
              <div className="w-full h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dashboard.agentRows}
                    layout="vertical"
                    margin={{ top: 6, right: 16, left: 4, bottom: 4 }}
                    barCategoryGap="24%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e2e8f0"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickFormatter={(v: number) => `${v}%`}
                    />
                    <YAxis
                      type="category"
                      dataKey="axisLabel"
                      tick={{ fontSize: 11, fill: '#334155' }}
                      tickLine={false}
                      axisLine={false}
                      width={78}
                    />
                    <Tooltip
                      cursor={{ fill: '#f8fafc' }}
                      content={<SlaChartTooltip />}
                    />
                    <ReferenceLine
                      x={dashboard.slaTargetPct}
                      stroke={CHART_COLORS.slaTarget}
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    <Bar
                      dataKey="slaAdherencePct"
                      name="SLA Adherence (%)"
                      radius={[0, 3, 3, 0]}
                      maxBarSize={20}
                      isAnimationActive={false}
                    >
                      {dashboard.agentRows.map((row) => (
                        <Cell
                          key={row.agentId}
                          fill={SLA_BAR_COLOR[row.slaStatus]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Agent Efficiency Breakdown Table */}
      <section
        aria-label="Agent efficiency and SLA adherence scorecard"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Agent Efficiency Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare execution speed, P95 latency, completion reliability, and SLA status per agent endpoint
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              aria-label="Sort agent efficiency table"
              data-testid="perf-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AgentEfficiencySortKey)}
              className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="sla">Sort: Highest SLA Adherence</option>
              <option value="fastest">Sort: Fastest Avg Duration</option>
              <option value="success-rate">Sort: Highest Success Rate</option>
              <option value="volume">Sort: Most Dispatches</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse" data-testid="perf-agent-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 pl-5 pr-3">Agent Partner</th>
                <th className="py-3 px-3 text-right">Avg Duration</th>
                <th className="py-3 px-3 text-right">P95 Duration</th>
                <th className="py-3 px-3 text-right">Success Rate</th>
                <th className="py-3 px-3 text-right">SLA Adherence</th>
                <th className="py-3 px-3 text-right">Dispatches</th>
                <th className="py-3 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {dashboard.agentRows.map((row) => (
                <tr
                  key={row.agentId}
                  data-testid={`perf-agent-row-${row.agentId}`}
                  className="hover:bg-slate-50/70 transition-colors"
                >
                  <td className="py-3.5 pl-5 pr-3">
                    <div className="min-w-[170px]">
                      <p className="font-medium text-slate-900">{row.agentName}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {row.provider} · {row.vertical}
                      </p>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {row.avgDurationFormatted}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {formatCompletionDuration(row.p95DurationSec)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    <div>{row.successRatePct.toFixed(1)}%</div>
                    <div className="text-[11px] text-slate-400">
                      {row.hasWindowActivity
                        ? `${row.succeededTasks}/${row.finalizedTasks} passed`
                        : 'Baseline rate'}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {row.slaAdherencePct.toFixed(1)}%
                    </div>
                    <div
                      className={`text-[11px] font-medium ${SLA_STATUS_TEXT_COLOR[row.slaStatus]}`}
                    >
                      {row.slaStatus}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {row.finalizedTasks}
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
