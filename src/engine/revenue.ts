import type { AgentVertical, SettlementRecord } from '../types/marketplace';
import { roundCurrency } from './dispatch';

export type RevenueTimeframe = '7d' | '14d' | '30d';

export interface DailyRevenuePoint {
  dateKey: string; // YYYY-MM-DD (UTC)
  label: string; // e.g., "Nov 22"
  settledVolumeUsd: number;
  lockedEscrowUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
  cumulativeFeeUsd: number;
  cumulativeVolumeUsd: number;
  dispatchCount: number;
}

export interface VerticalRevenueItem {
  vertical: AgentVertical;
  shortLabel: string;
  settledVolumeUsd: number;
  platformFeeUsd: number;
  sharePct: number;
  count: number;
}

export interface RevenuePeriodSummary {
  totalEscrowVolumeUsd: number;
  totalPlatformFeesUsd: number;
  avgDailyVolumeUsd: number;
  effectiveTakeRatePct: number;
  settledCount: number;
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

const VERTICAL_SHORT_LABELS: Record<AgentVertical, string> = {
  'Compliance & Audit': 'Compliance',
  'FinOps & Treasury': 'FinOps',
  'Legal & Contracts': 'Legal',
  'Supply Chain': 'Supply Chain',
  'Clinical & Life Sciences': 'Clinical',
};

function toUtcDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) {
    return '2026-11-22';
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatUtcShortDate(dateKey: string): string {
  const [, mmStr, ddStr] = dateKey.split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(mmStr) - 1));
  return `${MONTH_SHORT[monthIdx]} ${Number(ddStr)}`;
}

function getTimeframeDays(timeframe: RevenueTimeframe): number {
  if (timeframe === '7d') return 7;
  if (timeframe === '14d') return 14;
  return 30;
}

/**
 * Determines the latest UTC date present in the settlements dataset (fallback to referenceDateIso)
 * so historical series always anchor cleanly on the latest active day.
 */
export function resolveAnchorDateKey(
  settlements: SettlementRecord[],
  fallbackIso = '2026-11-22T23:00:00Z',
): string {
  let latest = toUtcDateKey(fallbackIso);
  for (const rec of settlements) {
    const key = toUtcDateKey(rec.settledAt);
    if (key > latest) {
      latest = key;
    }
  }
  return latest;
}

/**
 * Builds a continuous, gap-filled daily time series of historical escrow volume
 * and platform fee earnings for Recharts visualizations.
 */
export function buildRevenueTimeSeries(
  settlements: SettlementRecord[],
  timeframe: RevenueTimeframe,
  anchorIso?: string,
): DailyRevenuePoint[] {
  const days = getTimeframeDays(timeframe);
  const anchorKey = anchorIso ? toUtcDateKey(anchorIso) : resolveAnchorDateKey(settlements);
  const anchorDate = new Date(`${anchorKey}T00:00:00Z`);

  const buckets = new Map<string, DailyRevenuePoint>();
  const orderedKeys: string[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dt = new Date(anchorDate.getTime() - offset * 86_400_000);
    const key = toUtcDateKey(dt);
    orderedKeys.push(key);
    buckets.set(key, {
      dateKey: key,
      label: formatUtcShortDate(key),
      settledVolumeUsd: 0,
      lockedEscrowUsd: 0,
      platformFeeUsd: 0,
      providerPayoutUsd: 0,
      cumulativeFeeUsd: 0,
      cumulativeVolumeUsd: 0,
      dispatchCount: 0,
    });
  }

  for (const rec of settlements) {
    if (rec.status === 'refunded') continue;
    const key = toUtcDateKey(rec.settledAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;

    bucket.dispatchCount += 1;
    if (rec.status === 'settled') {
      bucket.settledVolumeUsd = roundCurrency(bucket.settledVolumeUsd + rec.grossUsd);
      bucket.platformFeeUsd = roundCurrency(bucket.platformFeeUsd + rec.platformFeeUsd);
      bucket.providerPayoutUsd = roundCurrency(bucket.providerPayoutUsd + rec.providerPayoutUsd);
    } else if (rec.status === 'locked') {
      bucket.lockedEscrowUsd = roundCurrency(bucket.lockedEscrowUsd + rec.grossUsd);
    }
  }

  let runningFees = 0;
  let runningVolume = 0;

  return orderedKeys.map((key) => {
    const point = buckets.get(key)!;
    runningFees = roundCurrency(runningFees + point.platformFeeUsd);
    runningVolume = roundCurrency(
      runningVolume + point.settledVolumeUsd + point.lockedEscrowUsd,
    );
    return {
      ...point,
      cumulativeFeeUsd: runningFees,
      cumulativeVolumeUsd: runningVolume,
    };
  });
}

/**
 * Summarizes period-level metrics strictly for the selected timeframe window.
 */
export function summarizeRevenuePeriod(series: DailyRevenuePoint[]): RevenuePeriodSummary {
  const totalSettled = series.reduce((sum, p) => sum + p.settledVolumeUsd, 0);
  const totalLocked = series.reduce((sum, p) => sum + p.lockedEscrowUsd, 0);
  const totalEscrowVolumeUsd = roundCurrency(totalSettled + totalLocked);
  const totalPlatformFeesUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.platformFeeUsd, 0),
  );
  const avgDailyVolumeUsd =
    series.length > 0 ? roundCurrency(totalEscrowVolumeUsd / series.length) : 0;
  const effectiveTakeRatePct =
    totalSettled > 0 ? Math.round((totalPlatformFeesUsd / totalSettled) * 1000) / 10 : 0;
  const settledCount = series.reduce((sum, p) => sum + p.dispatchCount, 0);

  return {
    totalEscrowVolumeUsd,
    totalPlatformFeesUsd,
    avgDailyVolumeUsd,
    effectiveTakeRatePct,
    settledCount,
  };
}

/**
 * Aggregates settled gross volume and platform fees by enterprise vertical
 * within the active timeframe window.
 */
export function buildVerticalRevenueBreakdown(
  settlements: SettlementRecord[],
  timeframe: RevenueTimeframe,
  anchorIso?: string,
): VerticalRevenueItem[] {
  const days = getTimeframeDays(timeframe);
  const anchorKey = anchorIso ? toUtcDateKey(anchorIso) : resolveAnchorDateKey(settlements);
  const anchorTime = new Date(`${anchorKey}T00:00:00Z`).getTime();
  const minTime = anchorTime - (days - 1) * 86_400_000;

  const map = new Map<
    AgentVertical,
    { settledVolumeUsd: number; platformFeeUsd: number; count: number }
  >();

  for (const rec of settlements) {
    if (rec.status !== 'settled') continue;
    const recKey = toUtcDateKey(rec.settledAt);
    const recTime = new Date(`${recKey}T00:00:00Z`).getTime();
    if (recTime < minTime || recTime > anchorTime) continue;

    const existing = map.get(rec.vertical) ?? {
      settledVolumeUsd: 0,
      platformFeeUsd: 0,
      count: 0,
    };
    existing.settledVolumeUsd = roundCurrency(existing.settledVolumeUsd + rec.grossUsd);
    existing.platformFeeUsd = roundCurrency(existing.platformFeeUsd + rec.platformFeeUsd);
    existing.count += 1;
    map.set(rec.vertical, existing);
  }

  const grandTotal = Array.from(map.values()).reduce((sum, v) => sum + v.settledVolumeUsd, 0);

  return Array.from(map.entries())
    .map(([vertical, agg]) => ({
      vertical,
      shortLabel: VERTICAL_SHORT_LABELS[vertical],
      settledVolumeUsd: agg.settledVolumeUsd,
      platformFeeUsd: agg.platformFeeUsd,
      sharePct: grandTotal > 0 ? Math.round((agg.settledVolumeUsd / grandTotal) * 1000) / 10 : 0,
      count: agg.count,
    }))
    .sort((a, b) => b.settledVolumeUsd - a.settledVolumeUsd);
}
