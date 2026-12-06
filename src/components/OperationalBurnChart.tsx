import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import {
  buildMonthlyOperationalBurnSeries,
  summarizeOperationalBurn,
  type BurnWindowMonths,
  type MonthlyBurnPoint,
} from '../engine/operationalBurn';

interface OperationalBurnChartProps {
  settlements: SettlementRecord[];
  micropayments: MicropaymentReceipt[];
}

type BurnChartMode = 'monthly' | 'cumulative';

const formatUsd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatMicroUsd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;

const formatEscrowTick = (value: number) => {
  if (value >= 1000) {
    return `$${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  }
  return `$${value}`;
};

const formatMicroTick = (value: number) => {
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
};

interface BurnTooltipEntry {
  payload?: MonthlyBurnPoint;
}

interface BurnTooltipProps {
  active?: boolean;
  label?: string;
  payload?: BurnTooltipEntry[];
  mode: BurnChartMode;
}

function OperationalBurnTooltip({ active, label, payload, mode }: BurnTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs min-w-[240px]">
      <div className="flex items-center justify-between gap-4 pb-1.5 mb-1.5 border-b border-slate-100">
        <span className="font-semibold text-slate-900">{label}</span>
        <span className="font-mono tabular-nums text-slate-500">
          {point.escrowCount} escrow · {point.micropaymentCount} calls
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-900 shrink-0" aria-hidden="true" />
            Settled Escrow
          </span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {formatUsd(point.escrowSettledUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-amber-500 shrink-0" aria-hidden="true" />
            Locked Escrow
          </span>
          <span className="font-mono tabular-nums text-slate-700">
            {formatUsd(point.escrowLockedUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-teal-600 shrink-0" aria-hidden="true" />
            Micropayments (MPP + x402)
          </span>
          <span className="font-mono tabular-nums font-medium text-teal-700">
            {formatMicroUsd(point.totalMicropaymentsUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pl-3.5 text-[11px] text-slate-500">
          <span>MPP / x402 split</span>
          <span className="font-mono tabular-nums">
            {formatMicroUsd(point.mppSpendUsd)} / {formatMicroUsd(point.x402SpendUsd)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1.5 mt-1.5 border-t border-slate-100">
          <span className="font-medium text-slate-700">
            {mode === 'cumulative' ? 'Cumulative Burn' : 'Month Total Burn'}
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {mode === 'cumulative'
              ? formatUsd(point.cumulativeBurnUsd)
              : formatUsd(point.totalBurnUsd)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function OperationalBurnChart({
  settlements,
  micropayments,
}: OperationalBurnChartProps) {
  const [windowMonths, setWindowMonths] = useState<BurnWindowMonths>(6);
  const [chartMode, setChartMode] = useState<BurnChartMode>('monthly');

  const series = useMemo(
    () => buildMonthlyOperationalBurnSeries(settlements, micropayments, windowMonths),
    [settlements, micropayments, windowMonths],
  );

  const summary = useMemo(() => summarizeOperationalBurn(series), [series]);

  const microAxisMax = useMemo(() => {
    const maxVal = series.reduce((m, p) => Math.max(m, p.totalMicropaymentsUsd), 0);
    if (maxVal <= 0) return 0.1;
    return Math.ceil(maxVal * 125) / 100;
  }, [series]);

  const channelBreakdown = useMemo(() => {
    const denom = summary.totalBurnUsd > 0 ? summary.totalBurnUsd : 1;
    const microDenom = summary.totalMicropaymentsUsd > 0 ? summary.totalMicropaymentsUsd : 1;

    return [
      {
        id: 'settled-escrow',
        label: 'Settled Escrow',
        railNote: 'Stripe SLA-cleared',
        swatchClass: 'bg-slate-900',
        amountDisplay: formatUsd(summary.totalEscrowSettledUsd),
        shareDisplay: `${((summary.totalEscrowSettledUsd / denom) * 100).toFixed(1)}% of burn`,
        barPct: Math.min(100, (summary.totalEscrowSettledUsd / denom) * 100),
      },
      {
        id: 'locked-escrow',
        label: 'Locked Escrow',
        railNote: 'Active in-flight A2A',
        swatchClass: 'bg-amber-500',
        amountDisplay: formatUsd(summary.totalEscrowLockedUsd),
        shareDisplay: `${((summary.totalEscrowLockedUsd / denom) * 100).toFixed(1)}% of burn`,
        barPct: Math.min(100, (summary.totalEscrowLockedUsd / denom) * 100),
      },
      {
        id: 'mpp-micro',
        label: 'MPP Micropayments',
        railNote: 'Stripe metered calls',
        swatchClass: 'bg-teal-600',
        amountDisplay: formatMicroUsd(summary.totalMppUsd),
        shareDisplay: `${((summary.totalMppUsd / microDenom) * 100).toFixed(0)}% of calls`,
        barPct: Math.min(100, (summary.totalMppUsd / microDenom) * 100),
      },
      {
        id: 'x402-micro',
        label: 'x402 Micropayments',
        railNote: 'USDC Base L2 calls',
        swatchClass: 'bg-sky-600',
        amountDisplay: formatMicroUsd(summary.totalX402Usd),
        shareDisplay: `${((summary.totalX402Usd / microDenom) * 100).toFixed(0)}% of calls`,
        barPct: Math.min(100, (summary.totalX402Usd / microDenom) * 100),
      },
    ];
  }, [summary]);

  const momLabel =
    summary.momBurnDeltaPct === null
      ? '—'
      : `${summary.momBurnDeltaPct >= 0 ? '+' : ''}${summary.momBurnDeltaPct.toFixed(1)}%`;

  const momToneClass =
    summary.momBurnDeltaPct === null
      ? 'text-slate-600'
      : summary.momBurnDeltaPct > 0
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <section
      aria-label="Monthly operational burn summary"
      data-testid="operational-burn-chart"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Monthly Operational Burn</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Combined monthly Stripe escrow spend and MPP/x402 pay-per-call micropayments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Chart Mode Switch */}
          <div
            role="tablist"
            aria-label="Operational burn view mode"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: 'monthly', label: 'Monthly Burn' },
                { id: 'cumulative', label: 'Cumulative' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={chartMode === mode.id}
                data-testid={`burn-mode-${mode.id}`}
                onClick={() => setChartMode(mode.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === mode.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Timeframe Switch */}
          <div
            role="tablist"
            aria-label="Operational burn timeframe"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {([3, 6] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={windowMonths === m}
                data-testid={`burn-window-${m}m`}
                onClick={() => setWindowMonths(m)}
                className={`px-2.5 py-1 text-xs font-medium font-mono rounded whitespace-nowrap shrink-0 transition-colors ${
                  windowMonths === m
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}M
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unboxed KPI & Inline Legend Strip */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:gap-x-2.5">
          <span className="text-slate-500">
            Total Burn ({windowMonths}M):{' '}
            <strong
              data-testid="burn-total-value"
              className="font-mono tabular-nums font-semibold text-slate-900"
            >
              {formatUsd(summary.totalBurnUsd)}
            </strong>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300">
            ·
          </span>
          <span className="text-slate-500">
            Avg / Month:{' '}
            <strong className="font-mono tabular-nums font-semibold text-slate-900">
              {formatUsd(summary.avgMonthlyBurnUsd)}
            </strong>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300">
            ·
          </span>
          <span className="text-slate-500">
            MoM Burn:{' '}
            <strong
              data-testid="burn-mom-delta"
              className={`font-mono tabular-nums font-semibold ${momToneClass}`}
            >
              {momLabel}
            </strong>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300">
            ·
          </span>
          <span className="text-slate-500">
            Run Rate:{' '}
            <strong className="font-mono tabular-nums font-semibold text-slate-900">
              $
              {summary.annualizedRunRateUsd.toLocaleString('en-US', {
                maximumFractionDigits: 0,
              })}
              /yr
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 shrink-0">
          {chartMode === 'monthly' ? (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-900" aria-hidden="true" />
                Settled Escrow
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
                Locked Escrow
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 h-0.5 bg-teal-600 rounded-full" aria-hidden="true" />
                Micropayments (right)
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-3 h-0.5 bg-blue-700 rounded-full" aria-hidden="true" />
              Cumulative Operational Burn
            </span>
          )}
        </div>
      </div>

      {/* Main 12-col Split: Recharts Canvas + Burn Channel Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="lg:col-span-8 p-5">
          {summary.totalBurnUsd === 0 ? (
            <div className="h-[280px] flex flex-col items-center justify-center text-center">
              <p className="text-sm font-medium text-slate-700">No operational spend recorded</p>
              <p className="mt-1 text-xs text-slate-500">
                Dispatch an agent or execute a pay-per-call rail to track monthly burn.
              </p>
            </div>
          ) : (
            <div className="h-[280px] w-full" data-testid="burn-recharts-wrapper">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'monthly' ? (
                  <ComposedChart
                    data={series}
                    margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                  >
                    <CartesianGrid
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="escrow"
                      tickFormatter={formatEscrowTick}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <YAxis
                      yAxisId="micro"
                      orientation="right"
                      domain={[0, microAxisMax]}
                      tickFormatter={formatMicroTick}
                      tick={{ fill: '#0F766E', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip
                      content={<OperationalBurnTooltip mode="monthly" />}
                      cursor={{ fill: '#F8FAFC' }}
                    />
                    <Bar
                      yAxisId="escrow"
                      dataKey="escrowSettledUsd"
                      name="Settled Escrow"
                      stackId="escrow"
                      fill="#0F172A"
                      maxBarSize={36}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="escrow"
                      dataKey="escrowLockedUsd"
                      name="Locked Escrow"
                      stackId="escrow"
                      fill="#F59E0B"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="micro"
                      type="monotone"
                      dataKey="totalMicropaymentsUsd"
                      name="Micropayments"
                      stroke="#0D9488"
                      strokeWidth={2.25}
                      dot={{ r: 3.5, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                      activeDot={{ r: 5, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                ) : (
                  <AreaChart
                    data={series}
                    margin={{ top: 10, right: 16, left: 0, bottom: 2 }}
                  >
                    <defs>
                      <linearGradient id="burnCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={formatEscrowTick}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      content={<OperationalBurnTooltip mode="cumulative" />}
                      cursor={{ stroke: '#94A3B8', strokeDasharray: '3 3' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeBurnUsd"
                      name="Cumulative Burn"
                      stroke="#1D4ED8"
                      strokeWidth={2.25}
                      fill="url(#burnCumulativeFill)"
                      dot={{ r: 3.5, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                      activeDot={{ r: 5, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right Panel: Burn Channel Mix */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-xs font-semibold text-slate-900">
                Burn Channel Mix ({windowMonths}M)
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {summary.escrowTxCount} escrow · {summary.micropaymentTxCount} calls
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {channelBreakdown.map((item) => (
                <div key={item.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-xs shrink-0 ${item.swatchClass}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 pl-3.5">{item.railNote}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                        {item.amountDisplay}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        {item.shareDisplay}
                      </p>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${item.swatchClass} rounded-full`}
                      style={{ width: `${Math.max(item.barPct > 0 ? 3 : 0, item.barPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Peak Burn Month</span>
            <span
              data-testid="burn-peak-month"
              className="font-mono tabular-nums font-semibold text-slate-900"
            >
              {summary.peakMonthLabel} · {formatUsd(summary.peakMonthBurnUsd)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
