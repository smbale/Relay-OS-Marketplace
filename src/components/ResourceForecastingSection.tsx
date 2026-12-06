import { useMemo, useState } from 'react';
import {
  Area,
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
import { Plus, Server } from 'lucide-react';
import type {
  AgentListing,
  AgentVertical,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';
import {
  buildResourceForecast,
  type ConstrainedAgentForecast,
  type ResourceForecastDay,
} from '../engine/resourceForecasting';

interface ResourceForecastingSectionProps {
  agents: AgentListing[];
  tasks: DispatchTask[];
  settlements: SettlementRecord[];
  onSpinUpAgentInstance?: (agentId: string) => void;
}

type ForecastMetricView = 'capacity' | 'compute';

const STATUS_TEXT_COLOR: Record<ConstrainedAgentForecast['statusLabel'], string> = {
  'Capacity Shortfall': 'text-red-700',
  'Near Capacity': 'text-amber-700',
  'Offline Standby': 'text-slate-600',
  'Headroom Ready': 'text-emerald-700',
};

const CHART_COLORS = {
  capacityLine: '#0f766e', // Teal-700 (Available Capacity Ceiling)
  capacityFill: '#ccfbf1', // Teal-100 subtle band
  demandBar: '#1d4ed8', // Blue-700 (Predicted Demand)
  backlogBar: '#64748b', // Slate-500 (Pending Task Carryover)
  scaleTrigger: '#d97706', // Amber-600 (85% Preemptive Scale Trigger)
} as const;

interface ForecastTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: ResourceForecastDay;
  }>;
  metricView: ForecastMetricView;
}

function ForecastTooltip({ active, payload, metricView }: ForecastTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const day = payload[0]?.payload;
  if (!day) return null;

  const riskLabel =
    day.riskLevel === 'shortfall'
      ? 'Capacity Shortfall'
      : day.riskLevel === 'elevated'
        ? 'Scale Recommended (>85%)'
        : 'Nominal Headroom';
  const riskColor =
    day.riskLevel === 'shortfall'
      ? 'text-red-700'
      : day.riskLevel === 'elevated'
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs max-w-[260px]">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-slate-900">{day.label}</p>
        <span className={`text-[11px] font-medium ${riskColor}`}>{riskLabel}</span>
      </div>

      {metricView === 'capacity' ? (
        <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Available Capacity</span>
            <span className="font-medium text-teal-700">
              {day.availableCapacitySlots} slots
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Predicted Demand</span>
            <span className="font-medium text-blue-700">
              {day.predictedDemandSlots.toFixed(1)} slots
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Pending Task Backlog</span>
            <span className="font-medium text-slate-700">
              {day.pendingBacklogSlots.toFixed(1)} slots
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
            <span className="font-sans text-slate-600">Projected Utilization</span>
            <span className={`font-semibold ${riskColor}`}>
              {day.utilizationPct.toFixed(1)}%
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Predicted Compute</span>
            <span className="font-medium text-blue-700">
              ${day.predictedComputeUsd.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Available Compute Cap</span>
            <span className="font-medium text-teal-700">
              ${day.capacityComputeBudgetUsd.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
            <span className="font-sans text-slate-600">Projected Utilization</span>
            <span className={`font-semibold ${riskColor}`}>
              {day.utilizationPct.toFixed(1)}%
            </span>
          </div>
        </div>
      )}

      {day.recommendedSpinUps > 0 && (
        <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-amber-800 font-medium">
          Preemptive action: spin up +{day.recommendedSpinUps}{' '}
          {day.recommendedSpinUps === 1 ? 'instance' : 'instances'} to stay under 85%
        </p>
      )}
    </div>
  );
}

export function ResourceForecastingSection({
  agents,
  tasks,
  settlements,
  onSpinUpAgentInstance,
}: ResourceForecastingSectionProps) {
  const [selectedVertical, setSelectedVertical] = useState<'all' | AgentVertical>('all');
  const [metricView, setMetricView] = useState<ForecastMetricView>('capacity');
  const [recentSpinUpId, setRecentSpinUpId] = useState<string | null>(null);

  const forecast = useMemo(
    () =>
      buildResourceForecast(agents, tasks, settlements, {
        vertical: selectedVertical,
        horizonDays: 7,
      }),
    [agents, tasks, settlements, selectedVertical],
  );

  const yAxisMax = useMemo(() => {
    if (forecast.days.length === 0) return 10;
    if (metricView === 'capacity') {
      const peak = Math.max(
        forecast.scaleTriggerSlots,
        ...forecast.days.map((d) =>
          Math.max(d.availableCapacitySlots, d.predictedDemandSlots),
        ),
      );
      return Math.max(10, Math.ceil((peak * 1.2) / 5) * 5);
    }
    const peakUsd = Math.max(
      ...forecast.days.map((d) =>
        Math.max(d.predictedComputeUsd, d.capacityComputeBudgetUsd),
      ),
    );
    return Math.max(100, Math.ceil((peakUsd * 1.2) / 100) * 100);
  }, [forecast, metricView]);

  const handleSpinUp = (agentId: string) => {
    onSpinUpAgentInstance?.(agentId);
    setRecentSpinUpId(agentId);
  };

  return (
    <section
      aria-label="7-Day Resource Forecasting"
      data-testid="resource-forecasting-section"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Resource Forecasting (Next 7 Days)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Predicted agent slot availability and compute demand from dispatch trends and{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {forecast.pendingTaskCount}
            </span>{' '}
            active/pending {forecast.pendingTaskCount === 1 ? 'task' : 'tasks'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Metric View Toggle */}
          <div
            role="tablist"
            aria-label="Select resource forecast metric"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metricView === 'capacity'}
              data-testid="forecast-metric-capacity"
              onClick={() => setMetricView('capacity')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                metricView === 'capacity'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Availability vs Demand
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metricView === 'compute'}
              data-testid="forecast-metric-compute"
              onClick={() => setMetricView('compute')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                metricView === 'compute'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Compute Demand ($)
            </button>
          </div>

          {/* Vertical Scope */}
          <select
            aria-label="Filter forecast by vertical"
            data-testid="forecast-vertical-filter"
            value={selectedVertical}
            onChange={(e) =>
              setSelectedVertical(e.target.value as 'all' | AgentVertical)
            }
            className="px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Verticals</option>
            {forecast.availableVerticals.map((vertical) => (
              <option key={vertical} value={vertical}>
                {vertical}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3-Column Forecast KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Peak 7-Day Utilization
          </p>
          <p
            data-testid="forecast-peak-utilization"
            className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
              forecast.peakUtilizationPct > 100
                ? 'text-red-700'
                : forecast.peakUtilizationPct >= 85
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {forecast.peakUtilizationPct.toFixed(1)}%
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Peak on <span className="font-medium text-slate-700">{forecast.peakDayLabel}</span>{' '}
            ·{' '}
            <span className="font-mono tabular-nums">
              {forecast.peakDemandSlots.toFixed(1)}/{forecast.currentOnlineCapacitySlots} slots
            </span>
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Predicted 7-Day Compute
          </p>
          <p
            data-testid="forecast-total-compute"
            className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900"
          >
            ${forecast.totalPredictedComputeUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {forecast.currentOnlineCapacitySlots} online parallel slots ready
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Recommended Preemptive Scale
          </p>
          <p
            data-testid="forecast-recommended-spinup"
            className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
              forecast.maxRecommendedSpinUps > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {forecast.maxRecommendedSpinUps > 0
              ? `+${forecast.maxRecommendedSpinUps} ${
                  forecast.maxRecommendedSpinUps === 1 ? 'instance' : 'instances'
                }`
              : 'Balanced (0)'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {forecast.shortfallDayCount > 0
              ? `${forecast.shortfallDayCount} ${
                  forecast.shortfallDayCount === 1 ? 'day' : 'days'
                } projected over capacity`
              : 'Target threshold: keep fleet under 85%'}
          </p>
        </div>
      </div>

      {/* Inline Legend Strip */}
      <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          {metricView === 'capacity' ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: CHART_COLORS.demandBar }}
                />
                Predicted Demand (Slots)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-3 h-0.5 shrink-0"
                  style={{ backgroundColor: CHART_COLORS.capacityLine }}
                />
                Available Capacity
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span
                  className="w-3 h-0.5 border-t border-dashed border-amber-600 shrink-0"
                />
                85% Scale Trigger (
                <span className="font-mono tabular-nums">{forecast.scaleTriggerSlots}</span> slots)
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: CHART_COLORS.demandBar }}
                />
                Predicted Daily Compute ($)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span
                  className="w-3 h-0.5 shrink-0"
                  style={{ backgroundColor: CHART_COLORS.capacityLine }}
                />
                Available Compute Ceiling ($)
              </span>
            </>
          )}
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          {forecast.days[0]?.label} → {forecast.days[forecast.days.length - 1]?.label}
        </span>
      </div>

      {/* Recharts 7-Day Composed Forecast Chart */}
      <div className="p-5" data-testid="forecast-chart-container">
        <div className="w-full h-[265px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={forecast.days}
              margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#475569' }}
                tickLine={false}
                axisLine={{ stroke: '#cbd5e1' }}
              />
              <YAxis
                domain={[0, yAxisMax]}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={58}
                tickFormatter={(value: number) =>
                  metricView === 'compute' ? `$${value}` : `${value}`
                }
              />
              <Tooltip
                cursor={{ fill: '#f8fafc' }}
                content={<ForecastTooltip metricView={metricView} />}
              />

              {metricView === 'capacity' ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="availableCapacitySlots"
                    name="Available Capacity"
                    fill={CHART_COLORS.capacityFill}
                    fillOpacity={0.35}
                    stroke="none"
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="predictedDemandSlots"
                    name="Predicted Demand"
                    fill={CHART_COLORS.demandBar}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={34}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="availableCapacitySlots"
                    name="Available Capacity"
                    stroke={CHART_COLORS.capacityLine}
                    strokeWidth={2}
                    dot={{ r: 3, fill: CHART_COLORS.capacityLine, strokeWidth: 0 }}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                  {forecast.scaleTriggerSlots > 0 && (
                    <ReferenceLine
                      y={forecast.scaleTriggerSlots}
                      stroke={CHART_COLORS.scaleTrigger}
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                  )}
                </>
              ) : (
                <>
                  <Area
                    type="monotone"
                    dataKey="capacityComputeBudgetUsd"
                    name="Available Compute Ceiling"
                    fill={CHART_COLORS.capacityFill}
                    fillOpacity={0.35}
                    stroke="none"
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="predictedComputeUsd"
                    name="Predicted Daily Compute ($)"
                    fill={CHART_COLORS.demandBar}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={34}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="capacityComputeBudgetUsd"
                    name="Available Compute Ceiling ($)"
                    stroke={CHART_COLORS.capacityLine}
                    strokeWidth={2}
                    dot={{ r: 3, fill: CHART_COLORS.capacityLine, strokeWidth: 0 }}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Preemptive Instance Spin-Up Queue */}
      <div className="border-t border-slate-200">
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900">
              Preemptive Fleet Scaling Controls
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Spin up parallel instances ahead of projected mid-week peaks
          </span>
        </div>

        {forecast.constrainedAgents.length === 0 ? (
          <div className="px-5 py-6 text-center text-xs text-slate-500">
            No agent endpoints available in this vertical.
          </div>
        ) : (
          <ul
            className="divide-y divide-slate-200"
            data-testid="forecast-spinup-list"
          >
            {forecast.constrainedAgents.slice(0, 4).map((agent) => (
              <li
                key={agent.agentId}
                data-testid={`forecast-agent-row-${agent.agentId}`}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-medium text-slate-900">{agent.agentName}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-slate-500">{agent.vertical}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className={`font-medium ${STATUS_TEXT_COLOR[agent.statusLabel]}`}>
                      {agent.statusLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    Active {agent.activeJobs}/{agent.maxConcurrency} slots (
                    {agent.availability === 'offline'
                      ? 'offline standby'
                      : `${agent.currentLoadPct.toFixed(0)}% load`}
                    )
                    {' · '}
                    {agent.pendingAssignedTasks} pending{' '}
                    {agent.pendingAssignedTasks === 1 ? 'task' : 'tasks'}
                    {' · '}${agent.estimatedComputeUsd.toFixed(2)} est. compute/task
                    {recentSpinUpId === agent.agentId && (
                      <span className="text-emerald-700 font-sans font-medium ml-2">
                        · Capacity expanded
                      </span>
                    )}
                  </p>
                </div>

                {onSpinUpAgentInstance && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid={`forecast-spinup-${agent.agentId}`}
                      onClick={() => handleSpinUp(agent.agentId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {agent.availability === 'offline'
                        ? 'Bring Online (+1)'
                        : 'Spin Up +1 Instance'}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
