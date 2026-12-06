import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SettlementRecord } from '../types/marketplace';
import {
  buildRevenueTimeSeries,
  buildVerticalRevenueBreakdown,
  summarizeRevenuePeriod,
  type DailyRevenuePoint,
  type RevenueTimeframe,
} from '../engine/revenue';

interface RevenueDashboardProps {
  settlements: SettlementRecord[];
}

type ChartMode = 'daily' | 'cumulative';

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: DailyRevenuePoint;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadEntry[];
}

function RevenueTooltip({ active, label, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs">
      <p className="font-semibold text-slate-900 mb-1.5">
        {label}
        {point ? (
          <span className="font-normal text-slate-500 ml-1.5 font-mono tabular-nums">
            · {point.dispatchCount} {point.dispatchCount === 1 ? 'dispatch' : 'dispatches'}
          </span>
        ) : null}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={String(entry.dataKey ?? entry.name)}
            className="flex items-center justify-between gap-5"
          >
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span
                className="w-2 h-2 rounded-xs shrink-0"
                style={{ backgroundColor: entry.color }}
                aria-hidden="true"
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              ${Number(entry.value ?? 0).toFixed(2)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface VerticalTooltipProps {
  active?: boolean;
  payload?: {
    payload?: {
      vertical: string;
      settledVolumeUsd: number;
      platformFeeUsd: number;
      sharePct: number;
      count: number;
    };
  }[];
}

function VerticalTooltip({ active, payload }: VerticalTooltipProps) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs">
      <p className="font-semibold text-slate-900 mb-1">{item.vertical}</p>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Settled Escrow</span>
          <span className="font-medium text-slate-900">${item.settledVolumeUsd.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Platform Fees (12%)</span>
          <span className="font-medium text-blue-700">${item.platformFeeUsd.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Share / Dispatches</span>
          <span className="text-slate-700">
            {item.sharePct.toFixed(1)}% · {item.count}
          </span>
        </div>
      </div>
    </div>
  );
}

const formatUsd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatUsdTick = (value: number) => {
  if (value >= 1000) {
    return `$${(value / 1000).toFixed(1)}k`;
  }
  return `$${value}`;
};

export function RevenueDashboard({ settlements }: RevenueDashboardProps) {
  const [timeframe, setTimeframe] = useState<RevenueTimeframe>('14d');
  const [chartMode, setChartMode] = useState<ChartMode>('daily');

  const series = useMemo(
    () => buildRevenueTimeSeries(settlements, timeframe),
    [settlements, timeframe],
  );

  const periodSummary = useMemo(() => summarizeRevenuePeriod(series), [series]);

  const verticalBreakdown = useMemo(
    () => buildVerticalRevenueBreakdown(settlements, timeframe),
    [settlements, timeframe],
  );

  return (
    <section
      aria-label="Revenue and escrow volume analytics"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      data-testid="revenue-dashboard"
    >
      {/* Dashboard Header & Interactive Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Escrow Volume &amp; Platform Fee Earnings
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Historical clearing volume and 12% orchestration fee accrual across settled and active
            escrows
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Metric View Segmented Control */}
          <div
            role="tablist"
            aria-label="Select revenue chart mode"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'daily'}
              onClick={() => setChartMode('daily')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                chartMode === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Flow
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'cumulative'}
              onClick={() => setChartMode('cumulative')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                chartMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cumulative
            </button>
          </div>

          {/* Timeframe Segmented Control */}
          <div
            role="tablist"
            aria-label="Select revenue timeframe"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: '7d', label: '7D' },
                { id: '14d', label: '14D' },
                { id: '30d', label: '30D' },
              ] as const
            ).map((tf) => (
              <button
                key={tf.id}
                type="button"
                role="tab"
                aria-selected={timeframe === tf.id}
                onClick={() => setTimeframe(tf.id)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded whitespace-nowrap transition-colors ${
                  timeframe === tf.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period Telemetry Strip */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span>
            <span className="text-slate-500">Period Volume: </span>
            <strong
              className="font-mono tabular-nums text-slate-900"
              data-testid="revenue-period-volume"
            >
              {formatUsd(periodSummary.totalEscrowVolumeUsd)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
            ·
          </span>
          <span>
            <span className="text-slate-500">Platform Fees Earned: </span>
            <strong
              className="font-mono tabular-nums text-blue-700"
              data-testid="revenue-period-fees"
            >
              {formatUsd(periodSummary.totalPlatformFeesUsd)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
            ·
          </span>
          <span>
            <span className="text-slate-500">Daily Avg: </span>
            <strong className="font-mono tabular-nums text-slate-900">
              {formatUsd(periodSummary.avgDailyVolumeUsd)}
            </strong>
          </span>
        </div>

        {/* Minimal Inline Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
          {chartMode === 'daily' ? (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 shrink-0" aria-hidden="true" />
                Settled Escrow
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 shrink-0" aria-hidden="true" />
                Locked Escrow
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 h-0.5 bg-blue-700 shrink-0" aria-hidden="true" />
                Platform Fee (12%)
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 shrink-0" aria-hidden="true" />
                Cumulative Volume
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 shrink-0" aria-hidden="true" />
                Cumulative Fees
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main 12-Col Chart Grid: 8 cols Time-Series + 4 cols Vertical Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        {/* Left: Primary Historical Time-Series Chart */}
        <div className="lg:col-span-8 p-5">
          <div className="h-[280px] w-full" data-testid="revenue-timeseries-chart">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'daily' ? (
                <ComposedChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    yAxisId="volume"
                    tickFormatter={formatUsdTick}
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <YAxis
                    yAxisId="fees"
                    orientation="right"
                    tickFormatter={formatUsdTick}
                    tick={{ fontSize: 11, fill: '#1d4ed8', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <Tooltip content={<RevenueTooltip />} />
                  <Bar
                    yAxisId="volume"
                    dataKey="settledVolumeUsd"
                    name="Settled Escrow"
                    stackId="escrow"
                    fill="#1e293b"
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    yAxisId="volume"
                    dataKey="lockedEscrowUsd"
                    name="Locked Escrow"
                    stackId="escrow"
                    fill="#fbbf24"
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                  <Line
                    yAxisId="fees"
                    type="monotone"
                    dataKey="platformFeeUsd"
                    name="Platform Fee (12%)"
                    stroke="#1d4ed8"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#1d4ed8', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: '#1d4ed8', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              ) : (
                <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cumVolumeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#334155" stopOpacity={0.16} />
                      <stop offset="95%" stopColor="#334155" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="cumFeesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    yAxisId="volume"
                    tickFormatter={formatUsdTick}
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <YAxis
                    yAxisId="fees"
                    orientation="right"
                    tickFormatter={formatUsdTick}
                    tick={{ fontSize: 11, fill: '#1d4ed8', fontFamily: 'IBM Plex Mono, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={48}
                  />
                  <Tooltip content={<RevenueTooltip />} />
                  <Area
                    yAxisId="volume"
                    type="monotone"
                    dataKey="cumulativeVolumeUsd"
                    name="Cumulative Escrow Volume"
                    stroke="#334155"
                    strokeWidth={1.75}
                    fill="url(#cumVolumeGrad)"
                  />
                  <Area
                    yAxisId="fees"
                    type="monotone"
                    dataKey="cumulativeFeeUsd"
                    name="Cumulative Platform Fees"
                    stroke="#1d4ed8"
                    strokeWidth={2}
                    fill="url(#cumFeesGrad)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Settled Volume by Vertical */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-900">
              Settled Volume by Vertical ({timeframe.toUpperCase()})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Gross cleared escrow and 12% fee yield per domain
            </p>
          </div>

          {verticalBreakdown.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No settled volume recorded in this window.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="h-[168px] w-full" data-testid="revenue-vertical-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={verticalBreakdown}
                    layout="vertical"
                    margin={{ top: 2, right: 24, left: 0, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis
                      type="number"
                      tickFormatter={formatUsdTick}
                      tick={{
                        fontSize: 10,
                        fill: '#64748b',
                        fontFamily: 'IBM Plex Mono, monospace',
                      }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortLabel"
                      width={88}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<VerticalTooltip />} />
                    <Bar
                      dataKey="settledVolumeUsd"
                      name="Settled Escrow"
                      fill="#1d4ed8"
                      radius={[0, 3, 3, 0]}
                      barSize={14}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <ul className="divide-y divide-slate-100 text-xs pt-2 border-t border-slate-200">
                {verticalBreakdown.slice(0, 3).map((item) => (
                  <li key={item.vertical} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-700 truncate">{item.vertical}</span>
                    <span className="font-mono tabular-nums text-slate-900 shrink-0">
                      ${item.platformFeeUsd.toFixed(2)}{' '}
                      <span className="text-slate-400">fee</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
