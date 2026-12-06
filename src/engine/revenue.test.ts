import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRevenueTimeSeries,
  buildVerticalRevenueBreakdown,
  summarizeRevenuePeriod,
} from './revenue';
import type { SettlementRecord } from '../types/marketplace';

const SAMPLE_RECORDS: SettlementRecord[] = [
  {
    id: 'stl-1',
    taskId: 'dsp-1',
    taskTitle: 'SOC2 Review',
    agentName: 'Veritas',
    provider: 'Kestrel',
    vertical: 'Compliance & Audit',
    settledAt: '2026-11-20T12:00:00Z',
    status: 'settled',
    grossUsd: 100,
    platformFeeUsd: 12,
    providerPayoutUsd: 88,
    slaVerified: true,
  },
  {
    id: 'stl-2',
    taskId: 'dsp-2',
    taskTitle: 'AWS Rebalance',
    agentName: 'LedgerHawk',
    provider: 'Strata',
    vertical: 'FinOps & Treasury',
    settledAt: '2026-11-22T15:00:00Z',
    status: 'settled',
    grossUsd: 200,
    platformFeeUsd: 24,
    providerPayoutUsd: 176,
    slaVerified: true,
  },
  {
    id: 'stl-3',
    taskId: 'dsp-3',
    taskTitle: 'Pending Legal Redline',
    agentName: 'Covenant',
    provider: 'Alder',
    vertical: 'Legal & Contracts',
    settledAt: '2026-11-22T18:00:00Z',
    status: 'locked',
    grossUsd: 150,
    platformFeeUsd: 18,
    providerPayoutUsd: 132,
    slaVerified: false,
  },
  {
    id: 'stl-4',
    taskId: 'dsp-4',
    taskTitle: 'Canceled Customs Job',
    agentName: 'Harborline',
    provider: 'Vanguard',
    vertical: 'Supply Chain',
    settledAt: '2026-11-22T19:00:00Z',
    status: 'refunded',
    grossUsd: 80,
    platformFeeUsd: 0,
    providerPayoutUsd: 0,
    slaVerified: false,
  },
  {
    id: 'stl-old',
    taskId: 'dsp-old',
    taskTitle: 'Older Clinical Screen',
    agentName: 'Helix',
    provider: 'Cortex',
    vertical: 'Clinical & Life Sciences',
    settledAt: '2026-11-05T10:00:00Z',
    status: 'settled',
    grossUsd: 300,
    platformFeeUsd: 36,
    providerPayoutUsd: 264,
    slaVerified: true,
  },
];

test('buildRevenueTimeSeries gap-fills daily buckets and excludes refunded records', () => {
  const series7d = buildRevenueTimeSeries(SAMPLE_RECORDS, '7d', '2026-11-22T22:00:00Z');
  assert.equal(series7d.length, 7);
  assert.equal(series7d[0].dateKey, '2026-11-16');
  assert.equal(series7d[6].dateKey, '2026-11-22');

  const nov20 = series7d.find((p) => p.dateKey === '2026-11-20');
  assert.ok(nov20);
  assert.equal(nov20.settledVolumeUsd, 100);
  assert.equal(nov20.platformFeeUsd, 12);
  assert.equal(nov20.cumulativeFeeUsd, 12);

  // Nov 22 includes settled ($200) + locked ($150) and excludes refunded ($80)
  const nov22 = series7d[6];
  assert.equal(nov22.settledVolumeUsd, 200);
  assert.equal(nov22.lockedEscrowUsd, 150);
  assert.equal(nov22.platformFeeUsd, 24);
  assert.equal(nov22.cumulativeFeeUsd, 36);
  assert.equal(nov22.cumulativeVolumeUsd, 450);
  assert.equal(nov22.dispatchCount, 2);
});

test('buildRevenueTimeSeries includes older records when timeframe expands to 30d', () => {
  const series30d = buildRevenueTimeSeries(SAMPLE_RECORDS, '30d', '2026-11-22T22:00:00Z');
  assert.equal(series30d.length, 30);
  const last = series30d[series30d.length - 1];
  // Settled fees across 30d: 36 (Nov 5) + 12 (Nov 20) + 24 (Nov 22) = 72
  assert.equal(last.cumulativeFeeUsd, 72);
  // Volume across 30d: 300 + 100 + 200 + 150 = 750
  assert.equal(last.cumulativeVolumeUsd, 750);
});

test('summarizeRevenuePeriod computes effective take rate and average daily volume', () => {
  const series7d = buildRevenueTimeSeries(SAMPLE_RECORDS, '7d', '2026-11-22T22:00:00Z');
  const summary = summarizeRevenuePeriod(series7d);
  assert.equal(summary.totalEscrowVolumeUsd, 450);
  assert.equal(summary.totalPlatformFeesUsd, 36);
  assert.equal(summary.effectiveTakeRatePct, 12);
  assert.equal(summary.settledCount, 3);
});

test('buildVerticalRevenueBreakdown ranks settled verticals descending within window', () => {
  const breakdown = buildVerticalRevenueBreakdown(SAMPLE_RECORDS, '7d', '2026-11-22T22:00:00Z');
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].vertical, 'FinOps & Treasury');
  assert.equal(breakdown[0].settledVolumeUsd, 200);
  assert.equal(breakdown[0].platformFeeUsd, 24);
  assert.equal(breakdown[1].vertical, 'Compliance & Audit');
  assert.equal(breakdown[1].settledVolumeUsd, 100);
});
