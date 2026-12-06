import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentPayoutLeaderboard,
  buildMonthlyPayoutRoiSeries,
  summarizeMonthlyRoi,
} from './roiAnalytics.ts';
import type { SettlementRecord } from '../types/marketplace';

const SAMPLE_MONTHLY: SettlementRecord[] = [
  {
    id: 'm-1',
    taskId: 'dsp-m1',
    taskTitle: 'Sep FinOps Audit',
    agentName: 'LedgerHawk Cloud FinOps',
    provider: 'Strata Telemetry Inc.',
    vertical: 'FinOps & Treasury',
    settledAt: '2026-09-14T12:00:00Z',
    status: 'settled',
    grossUsd: 200,
    platformFeeUsd: 24,
    providerPayoutUsd: 176,
    slaVerified: true,
  },
  {
    id: 'm-2',
    taskId: 'dsp-m2',
    taskTitle: 'Oct FinOps Rebalance',
    agentName: 'LedgerHawk Cloud FinOps',
    provider: 'Strata Telemetry Inc.',
    vertical: 'FinOps & Treasury',
    settledAt: '2026-10-10T15:00:00Z',
    status: 'settled',
    grossUsd: 250,
    platformFeeUsd: 30,
    providerPayoutUsd: 220,
    slaVerified: true,
  },
  {
    id: 'm-3',
    taskId: 'dsp-m3',
    taskTitle: 'Oct Refunded Customs Filing',
    agentName: 'Harborline Customs Broker',
    provider: 'Vanguard Freight Systems',
    vertical: 'Supply Chain',
    settledAt: '2026-10-18T11:00:00Z',
    status: 'refunded',
    grossUsd: 100,
    platformFeeUsd: 0,
    providerPayoutUsd: 0,
    slaVerified: false,
  },
  {
    id: 'm-4',
    taskId: 'dsp-m4',
    taskTitle: 'Nov FinOps Sweep',
    agentName: 'LedgerHawk Cloud FinOps',
    provider: 'Strata Telemetry Inc.',
    vertical: 'FinOps & Treasury',
    settledAt: '2026-11-12T10:00:00Z',
    status: 'settled',
    grossUsd: 500,
    platformFeeUsd: 60,
    providerPayoutUsd: 440,
    slaVerified: true,
  },
  {
    id: 'm-5',
    taskId: 'dsp-m5',
    taskTitle: 'Nov In-Progress Locked Escrow',
    agentName: 'Veritas SOC2 Auditor',
    provider: 'Kestrel Assurance Labs',
    vertical: 'Compliance & Audit',
    settledAt: '2026-11-22T18:00:00Z',
    status: 'locked',
    grossUsd: 150,
    platformFeeUsd: 18,
    providerPayoutUsd: 132,
    slaVerified: false,
  },
];

test('buildMonthlyPayoutRoiSeries gap-fills months and computes task success rate excluding locked tasks', () => {
  const series = buildMonthlyPayoutRoiSeries(SAMPLE_MONTHLY, 3, 'All', '2026-11-22T22:00:00Z');
  assert.equal(series.length, 3);
  assert.deepEqual(
    series.map((p) => p.monthKey),
    ['2026-09', '2026-10', '2026-11'],
  );

  // Sep: 1 settled / 1 finalized -> 100%
  assert.equal(series[0].providerPayoutUsd, 176);
  assert.equal(series[0].taskSuccessRatePct, 100);

  // Oct: 1 settled + 1 refunded -> 50% success rate, $100 refunded escrow
  assert.equal(series[1].providerPayoutUsd, 220);
  assert.equal(series[1].refundedUsd, 100);
  assert.equal(series[1].taskSuccessRatePct, 50);

  // Nov: 1 settled (locked task excluded from finalized success rate) -> 100%
  assert.equal(series[2].providerPayoutUsd, 440);
  assert.equal(series[2].totalFinalizedTasks, 1);
  assert.equal(series[2].taskSuccessRatePct, 100);
});

test('summarizeMonthlyRoi calculates MoM payout growth, success delta, and ROI multiple', () => {
  const series = buildMonthlyPayoutRoiSeries(SAMPLE_MONTHLY, 3, 'All', '2026-11-22T22:00:00Z');
  const summary = summarizeMonthlyRoi(series);

  assert.equal(summary.totalAgentPayoutsUsd, 836);
  assert.equal(summary.totalFinalizedTasks, 4);
  assert.equal(summary.successfulTasks, 3);
  assert.equal(summary.overallSuccessRatePct, 75);
  assert.equal(summary.refundedEscrowProtectedUsd, 100);
  // Nov ($440) vs Oct ($220) = +100%
  assert.equal(summary.payoutMoMGrowthPct, 100);
  // Nov (100%) vs Oct (50%) = +50 pts
  assert.equal(summary.successRateDeltaPts, 50);
  assert.ok(summary.estimatedRoiMultiple > 4);
});

test('vertical scope filtering isolates monthly series and agent leaderboard accurately', () => {
  const finopsSeries = buildMonthlyPayoutRoiSeries(
    SAMPLE_MONTHLY,
    3,
    'FinOps & Treasury',
    '2026-11-22T22:00:00Z',
  );
  assert.equal(finopsSeries[1].taskSuccessRatePct, 100);
  assert.equal(finopsSeries[1].refundedUsd, 0);

  const leaderboard = buildAgentPayoutLeaderboard(SAMPLE_MONTHLY, 3, 'All', '2026-11-22T22:00:00Z');
  assert.equal(leaderboard.length, 2);
  assert.equal(leaderboard[0].agentName, 'LedgerHawk Cloud FinOps');
  assert.equal(leaderboard[0].totalPayoutUsd, 836);
  assert.equal(leaderboard[0].successRatePct, 100);
  assert.equal(leaderboard[1].agentName, 'Harborline Customs Broker');
  assert.equal(leaderboard[1].successRatePct, 0);
});

test('buildMonthlyRoiCsv exports chronological monthly payout trends, MoM growth, and summary row', async () => {
  const { buildMonthlyRoiCsv, buildMonthlyRoiCsvFilename } = await import('./roiAnalytics.ts');
  const series = buildMonthlyPayoutRoiSeries(SAMPLE_MONTHLY, 3, 'All', '2026-11-22T22:00:00Z');
  const summary = summarizeMonthlyRoi(series);

  const csv = buildMonthlyRoiCsv(series, summary, {
    windowMonths: 3,
    verticalScope: 'All',
  });

  const lines = csv.split('\n');
  // 1 header + 3 monthly rows + 1 TOTAL summary row = 5 lines
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^Month Key,Month Label,Vertical Scope,Window \(Months\),Agent Payouts \(USD\),MoM Payout Growth \(%\)/);

  // Sep: first month has empty MoM growth, $176.00 payout, 100.0% success
  const sepCols = lines[1].split(',');
  assert.equal(sepCols[0], '2026-09');
  assert.equal(sepCols[4], '176.00');
  assert.equal(sepCols[5], '');
  assert.equal(sepCols[12], '100.0');

  // Oct: $220 vs $176 -> +25.0% MoM, $100.00 refunded, 50.0% success
  const octCols = lines[2].split(',');
  assert.equal(octCols[0], '2026-10');
  assert.equal(octCols[4], '220.00');
  assert.equal(octCols[5], '25.0');
  assert.equal(octCols[8], '100.00');
  assert.equal(octCols[12], '50.0');

  // Nov: $440 vs $220 -> +100.0% MoM
  const novCols = lines[3].split(',');
  assert.equal(novCols[0], '2026-11');
  assert.equal(novCols[4], '440.00');
  assert.equal(novCols[5], '100.0');

  // Summary row matches summarizeMonthlyRoi
  const totalCols = lines[4].split(',');
  assert.equal(totalCols[0], 'TOTAL');
  assert.equal(totalCols[4], '836.00');
  assert.equal(totalCols[5], '100.0');
  assert.equal(totalCols[9], '4');
  assert.equal(totalCols[10], '3');
  assert.equal(totalCols[11], '1');
  assert.equal(totalCols[12], '75.0');
  assert.equal(totalCols[15], summary.estimatedRoiMultiple.toFixed(1));

  assert.equal(
    buildMonthlyRoiCsvFilename('All', 6, 'acme-corp.com'),
    'relay-monthly-roi-acme-corp-com-all-verticals-6m.csv',
  );
  assert.equal(
    buildMonthlyRoiCsvFilename('FinOps & Treasury', 3, 'acme-corp.com'),
    'relay-monthly-roi-acme-corp-com-finops-treasury-3m.csv',
  );
});

test('buildMonthlyRoiCsv handles empty finalized series without NaN values', async () => {
  const { buildMonthlyRoiCsv } = await import('./roiAnalytics.ts');
  const series = buildMonthlyPayoutRoiSeries([], 3, 'Clinical & Life Sciences', '2026-11-22T22:00:00Z');
  const summary = summarizeMonthlyRoi(series);
  const csv = buildMonthlyRoiCsv(series, summary, {
    windowMonths: 3,
    verticalScope: 'Clinical & Life Sciences',
  });

  assert.equal(csv.includes('NaN'), false);
  assert.equal(csv.includes('Infinity'), false);
  const lines = csv.split('\n');
  assert.equal(lines.length, 5);
  assert.match(lines[4], /^TOTAL,Summary \(3M\),Clinical & Life Sciences,3M,0\.00,,0\.00/);
});
