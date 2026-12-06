import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import { roundCurrency } from './dispatch';

export type BurnWindowMonths = 3 | 6;

export interface MonthlyBurnPoint {
  monthKey: string; // YYYY-MM (UTC)
  label: string; // e.g., "Nov '26"
  escrowSettledUsd: number;
  escrowLockedUsd: number;
  totalEscrowUsd: number;
  mppSpendUsd: number;
  x402SpendUsd: number;
  totalMicropaymentsUsd: number;
  totalBurnUsd: number;
  cumulativeBurnUsd: number;
  escrowCount: number;
  micropaymentCount: number;
}

export interface OperationalBurnSummary {
  totalBurnUsd: number;
  totalEscrowUsd: number;
  totalEscrowSettledUsd: number;
  totalEscrowLockedUsd: number;
  totalMicropaymentsUsd: number;
  totalMppUsd: number;
  totalX402Usd: number;
  avgMonthlyBurnUsd: number;
  latestMonthBurnUsd: number;
  momBurnDeltaPct: number | null;
  annualizedRunRateUsd: number;
  peakMonthLabel: string;
  peakMonthBurnUsd: number;
  escrowTxCount: number;
  micropaymentTxCount: number;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function roundMicro(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function toUtcMonthKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) {
    return '2026-11';
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

function formatMonthLabel(monthKey: string): string {
  const [yyyyStr, mmStr] = monthKey.split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(mmStr) - 1));
  return `${MONTH_SHORT[monthIdx]} '${yyyyStr.slice(-2)}`;
}

/**
 * Resolves the latest UTC month present across settlements and micropayments.
 */
export function resolveBurnAnchorMonthKey(
  settlements: SettlementRecord[],
  micropayments: MicropaymentReceipt[],
  fallbackIso = '2026-11-22T23:00:00Z',
): string {
  let latest = toUtcMonthKey(fallbackIso);
  for (const rec of settlements) {
    const key = toUtcMonthKey(rec.settledAt);
    if (key > latest) latest = key;
  }
  for (const mpy of micropayments) {
    const key = toUtcMonthKey(mpy.timestamp);
    if (key > latest) latest = key;
  }
  return latest;
}

function buildOrderedMonthKeys(anchorMonthKey: string, months: BurnWindowMonths): string[] {
  const [yearStr, monthStr] = anchorMonthKey.split('-');
  const anchorYear = Number(yearStr);
  const anchorMonthIdx = Number(monthStr) - 1;
  const keys: string[] = [];

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const dt = new Date(Date.UTC(anchorYear, anchorMonthIdx - offset, 1));
    keys.push(toUtcMonthKey(dt));
  }
  return keys;
}

/**
 * Aggregates monthly operational burn across Stripe escrow settlements (settled + active locked)
 * and pay-per-call micropayments (MPP + x402). Excludes refunded escrows and rejected calls.
 */
export function buildMonthlyOperationalBurnSeries(
  settlements: SettlementRecord[],
  micropayments: MicropaymentReceipt[],
  months: BurnWindowMonths,
  anchorIso?: string,
): MonthlyBurnPoint[] {
  const anchorMonthKey = anchorIso
    ? toUtcMonthKey(anchorIso)
    : resolveBurnAnchorMonthKey(settlements, micropayments);
  const orderedKeys = buildOrderedMonthKeys(anchorMonthKey, months);

  const buckets = new Map<string, MonthlyBurnPoint>();
  for (const key of orderedKeys) {
    buckets.set(key, {
      monthKey: key,
      label: formatMonthLabel(key),
      escrowSettledUsd: 0,
      escrowLockedUsd: 0,
      totalEscrowUsd: 0,
      mppSpendUsd: 0,
      x402SpendUsd: 0,
      totalMicropaymentsUsd: 0,
      totalBurnUsd: 0,
      cumulativeBurnUsd: 0,
      escrowCount: 0,
      micropaymentCount: 0,
    });
  }

  for (const rec of settlements) {
    if (rec.status === 'refunded') continue;
    const key = toUtcMonthKey(rec.settledAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;

    const gross = Number.isFinite(rec.grossUsd) ? Math.max(0, rec.grossUsd) : 0;
    bucket.escrowCount += 1;
    if (rec.status === 'settled') {
      bucket.escrowSettledUsd = roundCurrency(bucket.escrowSettledUsd + gross);
    } else if (rec.status === 'locked') {
      bucket.escrowLockedUsd = roundCurrency(bucket.escrowLockedUsd + gross);
    }
  }

  for (const mpy of micropayments) {
    if (mpy.status !== 'settled') continue;
    const key = toUtcMonthKey(mpy.timestamp);
    const bucket = buckets.get(key);
    if (!bucket) continue;

    const amount = Number.isFinite(mpy.amountUsd) ? Math.max(0, mpy.amountUsd) : 0;
    bucket.micropaymentCount += 1;
    if (mpy.protocol === 'MPP') {
      bucket.mppSpendUsd = roundMicro(bucket.mppSpendUsd + amount);
    } else {
      bucket.x402SpendUsd = roundMicro(bucket.x402SpendUsd + amount);
    }
  }

  let runningCumulative = 0;

  return orderedKeys.map((key) => {
    const b = buckets.get(key)!;
    const totalEscrowUsd = roundCurrency(b.escrowSettledUsd + b.escrowLockedUsd);
    const totalMicropaymentsUsd = roundMicro(b.mppSpendUsd + b.x402SpendUsd);
    const totalBurnUsd = roundMicro(totalEscrowUsd + totalMicropaymentsUsd);
    runningCumulative = roundMicro(runningCumulative + totalBurnUsd);

    return {
      ...b,
      totalEscrowUsd,
      totalMicropaymentsUsd,
      totalBurnUsd,
      cumulativeBurnUsd: runningCumulative,
    };
  });
}

/**
 * Summarizes period-level operational burn KPIs, MoM trend, and annualized run rate.
 */
export function summarizeOperationalBurn(series: MonthlyBurnPoint[]): OperationalBurnSummary {
  const totalEscrowSettledUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.escrowSettledUsd, 0),
  );
  const totalEscrowLockedUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.escrowLockedUsd, 0),
  );
  const totalEscrowUsd = roundCurrency(totalEscrowSettledUsd + totalEscrowLockedUsd);
  const totalMppUsd = roundMicro(series.reduce((sum, p) => sum + p.mppSpendUsd, 0));
  const totalX402Usd = roundMicro(series.reduce((sum, p) => sum + p.x402SpendUsd, 0));
  const totalMicropaymentsUsd = roundMicro(totalMppUsd + totalX402Usd);
  const totalBurnUsd = roundMicro(totalEscrowUsd + totalMicropaymentsUsd);

  const avgMonthlyBurnUsd =
    series.length > 0 ? roundCurrency(totalBurnUsd / series.length) : 0;
  const latest = series[series.length - 1];
  const previous = series.length >= 2 ? series[series.length - 2] : undefined;

  const latestMonthBurnUsd = latest ? latest.totalBurnUsd : 0;
  const momBurnDeltaPct =
    previous && previous.totalBurnUsd > 0 && latest
      ? Math.round(((latest.totalBurnUsd - previous.totalBurnUsd) / previous.totalBurnUsd) * 1000) /
        10
      : null;

  const annualizedRunRateUsd = roundCurrency(latestMonthBurnUsd * 12);

  let peakMonthLabel = '—';
  let peakMonthBurnUsd = 0;
  for (const point of series) {
    if (point.totalBurnUsd > peakMonthBurnUsd) {
      peakMonthBurnUsd = point.totalBurnUsd;
      peakMonthLabel = point.label;
    }
  }

  const escrowTxCount = series.reduce((sum, p) => sum + p.escrowCount, 0);
  const micropaymentTxCount = series.reduce((sum, p) => sum + p.micropaymentCount, 0);

  return {
    totalBurnUsd,
    totalEscrowUsd,
    totalEscrowSettledUsd,
    totalEscrowLockedUsd,
    totalMicropaymentsUsd,
    totalMppUsd,
    totalX402Usd,
    avgMonthlyBurnUsd,
    latestMonthBurnUsd,
    momBurnDeltaPct,
    annualizedRunRateUsd,
    peakMonthLabel,
    peakMonthBurnUsd,
    escrowTxCount,
    micropaymentTxCount,
  };
}
