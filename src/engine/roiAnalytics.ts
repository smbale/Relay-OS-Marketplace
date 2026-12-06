import type { AgentVertical, SettlementRecord } from '../types/marketplace';
import { roundCurrency } from './dispatch';

export type RoiWindowMonths = 3 | 6;
export type VerticalScope = 'All' | AgentVertical;

export interface MonthlyPayoutRoiPoint {
  monthKey: string; // YYYY-MM (UTC)
  label: string; // e.g., "Jun '26"
  providerPayoutUsd: number;
  grossSettledUsd: number;
  platformFeeUsd: number;
  refundedUsd: number;
  totalFinalizedTasks: number;
  successfulTasks: number;
  refundedTasks: number;
  taskSuccessRatePct: number;
  avgPayoutPerTaskUsd: number;
  estimatedEnterpriseValueUsd: number;
}

export interface AgentPayoutPerformanceItem {
  agentName: string;
  provider: string;
  vertical: AgentVertical;
  totalPayoutUsd: number;
  settledTasks: number;
  refundedTasks: number;
  successRatePct: number;
  avgPayoutUsd: number;
}

export interface MonthlyRoiSummary {
  totalAgentPayoutsUsd: number;
  overallSuccessRatePct: number;
  payoutMoMGrowthPct: number | null;
  successRateDeltaPts: number | null;
  totalFinalizedTasks: number;
  successfulTasks: number;
  refundedEscrowProtectedUsd: number;
  estimatedEnterpriseValueUsd: number;
  estimatedRoiMultiple: number;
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

/**
 * Conservative benchmark manual-labor replacement multiples per vertical
 * (e.g., 1 settled FinOps / Compliance / Legal / Clinical task vs internal FTE & external counsel cost).
 */
const VERTICAL_BENCHMARK_ROI_MULTIPLE: Record<AgentVertical, number> = {
  'FinOps & Treasury': 5.4,
  'Compliance & Audit': 4.6,
  'Legal & Contracts': 5.8,
  'Supply Chain': 4.2,
  'Clinical & Life Sciences': 6.1,
};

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
  const shortYear = yyyyStr.slice(-2);
  return `${MONTH_SHORT[monthIdx]} '${shortYear}`;
}

export function resolveAnchorMonthKey(
  settlements: SettlementRecord[],
  fallbackIso = '2026-11-22T23:00:00Z',
): string {
  let latest = toUtcMonthKey(fallbackIso);
  for (const rec of settlements) {
    const key = toUtcMonthKey(rec.settledAt);
    if (key > latest) {
      latest = key;
    }
  }
  return latest;
}

function buildOrderedMonthKeys(anchorMonthKey: string, months: RoiWindowMonths): string[] {
  const [yearStr, monthStr] = anchorMonthKey.split('-');
  const anchorYear = Number(yearStr);
  const anchorMonthIndex = Number(monthStr) - 1; // 0-based
  const keys: string[] = [];

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(anchorYear, anchorMonthIndex - offset, 1));
    keys.push(toUtcMonthKey(d));
  }
  return keys;
}

/**
 * Builds a continuous, gap-filled monthly time series of AI agent payouts (88% share),
 * refunded escrow protection, and SLA-verified task success rates.
 */
export function buildMonthlyPayoutRoiSeries(
  settlements: SettlementRecord[],
  months: RoiWindowMonths,
  verticalScope: VerticalScope = 'All',
  anchorIso?: string,
): MonthlyPayoutRoiPoint[] {
  const anchorMonthKey = anchorIso
    ? toUtcMonthKey(anchorIso)
    : resolveAnchorMonthKey(settlements);
  const orderedKeys = buildOrderedMonthKeys(anchorMonthKey, months);

  const buckets = new Map<string, MonthlyPayoutRoiPoint>();
  for (const key of orderedKeys) {
    buckets.set(key, {
      monthKey: key,
      label: formatMonthLabel(key),
      providerPayoutUsd: 0,
      grossSettledUsd: 0,
      platformFeeUsd: 0,
      refundedUsd: 0,
      totalFinalizedTasks: 0,
      successfulTasks: 0,
      refundedTasks: 0,
      taskSuccessRatePct: 0,
      avgPayoutPerTaskUsd: 0,
      estimatedEnterpriseValueUsd: 0,
    });
  }

  for (const rec of settlements) {
    if (verticalScope !== 'All' && rec.vertical !== verticalScope) continue;
    // Only finalized tasks (settled or refunded) determine realized payouts & task success rate
    if (rec.status !== 'settled' && rec.status !== 'refunded') continue;

    const key = toUtcMonthKey(rec.settledAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;

    bucket.totalFinalizedTasks += 1;
    if (rec.status === 'settled') {
      bucket.successfulTasks += 1;
      bucket.providerPayoutUsd = roundCurrency(bucket.providerPayoutUsd + rec.providerPayoutUsd);
      bucket.grossSettledUsd = roundCurrency(bucket.grossSettledUsd + rec.grossUsd);
      bucket.platformFeeUsd = roundCurrency(bucket.platformFeeUsd + rec.platformFeeUsd);
      const multiple = VERTICAL_BENCHMARK_ROI_MULTIPLE[rec.vertical] ?? 4.5;
      bucket.estimatedEnterpriseValueUsd = roundCurrency(
        bucket.estimatedEnterpriseValueUsd + rec.grossUsd * multiple,
      );
    } else if (rec.status === 'refunded') {
      bucket.refundedTasks += 1;
      bucket.refundedUsd = roundCurrency(bucket.refundedUsd + rec.grossUsd);
    }
  }

  return orderedKeys.map((key) => {
    const point = buckets.get(key)!;
    const taskSuccessRatePct =
      point.totalFinalizedTasks > 0
        ? Math.round((point.successfulTasks / point.totalFinalizedTasks) * 1000) / 10
        : 0;
    const avgPayoutPerTaskUsd =
      point.successfulTasks > 0
        ? roundCurrency(point.providerPayoutUsd / point.successfulTasks)
        : 0;
    return {
      ...point,
      taskSuccessRatePct,
      avgPayoutPerTaskUsd,
    };
  });
}

/**
 * Summarizes enterprise ROI, total agent payouts, MoM growth, and overall task success rate
 * for the selected monthly series.
 */
export function summarizeMonthlyRoi(series: MonthlyPayoutRoiPoint[]): MonthlyRoiSummary {
  const totalAgentPayoutsUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.providerPayoutUsd, 0),
  );
  const totalGrossSettledUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.grossSettledUsd, 0),
  );
  const refundedEscrowProtectedUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.refundedUsd, 0),
  );
  const estimatedEnterpriseValueUsd = roundCurrency(
    series.reduce((sum, p) => sum + p.estimatedEnterpriseValueUsd, 0),
  );
  const totalFinalizedTasks = series.reduce((sum, p) => sum + p.totalFinalizedTasks, 0);
  const successfulTasks = series.reduce((sum, p) => sum + p.successfulTasks, 0);

  const overallSuccessRatePct =
    totalFinalizedTasks > 0
      ? Math.round((successfulTasks / totalFinalizedTasks) * 1000) / 10
      : 0;

  const estimatedRoiMultiple =
    totalGrossSettledUsd > 0
      ? Math.round((estimatedEnterpriseValueUsd / totalGrossSettledUsd) * 10) / 10
      : 0;

  let payoutMoMGrowthPct: number | null = null;
  let successRateDeltaPts: number | null = null;

  if (series.length >= 2) {
    const latest = series[series.length - 1];
    const prev = series[series.length - 2];
    if (prev.providerPayoutUsd > 0) {
      payoutMoMGrowthPct =
        Math.round(((latest.providerPayoutUsd - prev.providerPayoutUsd) / prev.providerPayoutUsd) * 1000) /
        10;
    }
    if (prev.totalFinalizedTasks > 0 && latest.totalFinalizedTasks > 0) {
      successRateDeltaPts =
        Math.round((latest.taskSuccessRatePct - prev.taskSuccessRatePct) * 10) / 10;
    }
  }

  return {
    totalAgentPayoutsUsd,
    overallSuccessRatePct,
    payoutMoMGrowthPct,
    successRateDeltaPts,
    totalFinalizedTasks,
    successfulTasks,
    refundedEscrowProtectedUsd,
    estimatedEnterpriseValueUsd,
    estimatedRoiMultiple,
  };
}

/**
 * Ranks individual AI agents by total realized payouts and SLA task success rate
 * within the selected monthly window and vertical scope.
 */
export function buildAgentPayoutLeaderboard(
  settlements: SettlementRecord[],
  months: RoiWindowMonths,
  verticalScope: VerticalScope = 'All',
  anchorIso?: string,
): AgentPayoutPerformanceItem[] {
  const anchorMonthKey = anchorIso
    ? toUtcMonthKey(anchorIso)
    : resolveAnchorMonthKey(settlements);
  const allowedMonths = new Set(buildOrderedMonthKeys(anchorMonthKey, months));

  const map = new Map<
    string,
    {
      agentName: string;
      provider: string;
      vertical: AgentVertical;
      totalPayoutUsd: number;
      settledTasks: number;
      refundedTasks: number;
    }
  >();

  for (const rec of settlements) {
    if (verticalScope !== 'All' && rec.vertical !== verticalScope) continue;
    if (rec.status !== 'settled' && rec.status !== 'refunded') continue;
    const key = toUtcMonthKey(rec.settledAt);
    if (!allowedMonths.has(key)) continue;

    const existing = map.get(rec.agentName) ?? {
      agentName: rec.agentName,
      provider: rec.provider,
      vertical: rec.vertical,
      totalPayoutUsd: 0,
      settledTasks: 0,
      refundedTasks: 0,
    };

    if (rec.status === 'settled') {
      existing.totalPayoutUsd = roundCurrency(existing.totalPayoutUsd + rec.providerPayoutUsd);
      existing.settledTasks += 1;
    } else if (rec.status === 'refunded') {
      existing.refundedTasks += 1;
    }
    map.set(rec.agentName, existing);
  }

  return Array.from(map.values())
    .map((agg) => {
      const total = agg.settledTasks + agg.refundedTasks;
      return {
        ...agg,
        successRatePct: total > 0 ? Math.round((agg.settledTasks / total) * 1000) / 10 : 0,
        avgPayoutUsd:
          agg.settledTasks > 0 ? roundCurrency(agg.totalPayoutUsd / agg.settledTasks) : 0,
      };
    })
    .sort((a, b) => b.totalPayoutUsd - a.totalPayoutUsd);
}

function escapeCsvField(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function slugifySegment(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Generates a sanitized enterprise report filename for the monthly ROI CSV download.
 */
export function buildMonthlyRoiCsvFilename(
  verticalScope: VerticalScope,
  windowMonths: RoiWindowMonths,
  organizationDomain?: string,
): string {
  const parts = ['relay-monthly-roi'];
  const orgSlug = organizationDomain ? slugifySegment(organizationDomain) : '';
  if (orgSlug) parts.push(orgSlug);
  const scopeSlug = verticalScope === 'All' ? 'all-verticals' : slugifySegment(verticalScope);
  parts.push(scopeSlug || 'all-verticals');
  parts.push(`${windowMonths}m`);
  return `${parts.join('-')}.csv`;
}

export interface MonthlyRoiCsvOptions {
  windowMonths: RoiWindowMonths;
  verticalScope: VerticalScope;
}

/**
 * Serializes monthly agent payout trends, SLA task success rates, MoM growth,
 * and enterprise ROI summary metrics into an RFC 4180 CSV report.
 */
export function buildMonthlyRoiCsv(
  series: MonthlyPayoutRoiPoint[],
  summary: MonthlyRoiSummary,
  options: MonthlyRoiCsvOptions,
): string {
  const headers = [
    'Month Key',
    'Month Label',
    'Vertical Scope',
    'Window (Months)',
    'Agent Payouts (USD)',
    'MoM Payout Growth (%)',
    'Gross Settled (USD)',
    'Platform Fee 12% (USD)',
    'Refunded Escrow (USD)',
    'Finalized Tasks',
    'Successful Tasks',
    'Refunded Tasks',
    'Task Success Rate (%)',
    'Avg Payout / Task (USD)',
    'Est. Enterprise Value (USD)',
    'Est. ROI Multiple (x)',
  ];

  const scopeLabel = options.verticalScope === 'All' ? 'All Verticals' : options.verticalScope;

  const monthlyRows = series.map((point, index) => {
    let momGrowthStr = '';
    if (index > 0) {
      const prevPayout = series[index - 1].providerPayoutUsd;
      if (prevPayout > 0) {
        const pct =
          Math.round(((point.providerPayoutUsd - prevPayout) / prevPayout) * 1000) / 10;
        momGrowthStr = pct.toFixed(1);
      }
    }

    const monthlyRoiMultiple =
      point.grossSettledUsd > 0
        ? Math.round((point.estimatedEnterpriseValueUsd / point.grossSettledUsd) * 10) / 10
        : 0;

    return [
      point.monthKey,
      point.label,
      scopeLabel,
      `${options.windowMonths}M`,
      point.providerPayoutUsd.toFixed(2),
      momGrowthStr,
      point.grossSettledUsd.toFixed(2),
      point.platformFeeUsd.toFixed(2),
      point.refundedUsd.toFixed(2),
      point.totalFinalizedTasks,
      point.successfulTasks,
      point.refundedTasks,
      point.taskSuccessRatePct.toFixed(1),
      point.avgPayoutPerTaskUsd.toFixed(2),
      point.estimatedEnterpriseValueUsd.toFixed(2),
      monthlyRoiMultiple.toFixed(1),
    ];
  });

  const totalGrossSettled = roundCurrency(
    series.reduce((sum, p) => sum + p.grossSettledUsd, 0),
  );
  const totalPlatformFees = roundCurrency(
    series.reduce((sum, p) => sum + p.platformFeeUsd, 0),
  );
  const totalRefundedTasks = series.reduce((sum, p) => sum + p.refundedTasks, 0);
  const overallAvgPayout =
    summary.successfulTasks > 0
      ? roundCurrency(summary.totalAgentPayoutsUsd / summary.successfulTasks)
      : 0;

  const summaryRow = [
    'TOTAL',
    `Summary (${options.windowMonths}M)`,
    scopeLabel,
    `${options.windowMonths}M`,
    summary.totalAgentPayoutsUsd.toFixed(2),
    summary.payoutMoMGrowthPct !== null ? summary.payoutMoMGrowthPct.toFixed(1) : '',
    totalGrossSettled.toFixed(2),
    totalPlatformFees.toFixed(2),
    summary.refundedEscrowProtectedUsd.toFixed(2),
    summary.totalFinalizedTasks,
    summary.successfulTasks,
    totalRefundedTasks,
    summary.overallSuccessRatePct.toFixed(1),
    overallAvgPayout.toFixed(2),
    summary.estimatedEnterpriseValueUsd.toFixed(2),
    summary.estimatedRoiMultiple.toFixed(1),
  ];

  return [headers, ...monthlyRows, summaryRow]
    .map((row) => row.map(escapeCsvField).join(','))
    .join('\n');
}
