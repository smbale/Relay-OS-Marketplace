import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyOperationalBurnSeries,
  summarizeOperationalBurn,
} from './operationalBurn';
import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import { SEED_MICROPAYMENTS, SEED_SETTLEMENTS } from '../data/seedData';

test('buildMonthlyOperationalBurnSeries combines escrow and micropayments per month and excludes refunded/rejected', () => {
  const sampleSettlements: SettlementRecord[] = [
    {
      id: 'stl-1',
      taskId: 'dsp-1',
      taskTitle: 'Settled Oct Task',
      agentName: 'Veritas SOC2 Auditor',
      provider: 'Kestrel',
      vertical: 'Compliance & Audit',
      settledAt: '2026-10-15T12:00:00Z',
      status: 'settled',
      grossUsd: 400,
      platformFeeUsd: 48,
      providerPayoutUsd: 352,
      slaVerified: true,
    },
    {
      id: 'stl-2',
      taskId: 'dsp-2',
      taskTitle: 'Refunded Oct Task',
      agentName: 'Veritas SOC2 Auditor',
      provider: 'Kestrel',
      vertical: 'Compliance & Audit',
      settledAt: '2026-10-18T12:00:00Z',
      status: 'refunded',
      grossUsd: 250,
      platformFeeUsd: 0,
      providerPayoutUsd: 0,
      slaVerified: false,
    },
    {
      id: 'stl-3',
      taskId: 'dsp-3',
      taskTitle: 'Settled Nov Task',
      agentName: 'LedgerHawk Cloud FinOps',
      provider: 'Strata',
      vertical: 'FinOps & Treasury',
      settledAt: '2026-11-10T10:00:00Z',
      status: 'settled',
      grossUsd: 500,
      platformFeeUsd: 60,
      providerPayoutUsd: 440,
      slaVerified: true,
    },
    {
      id: 'stl-4',
      taskId: 'dsp-4',
      taskTitle: 'Locked Nov Escrow',
      agentName: 'LedgerHawk Cloud FinOps',
      provider: 'Strata',
      vertical: 'FinOps & Treasury',
      settledAt: '2026-11-22T10:00:00Z',
      status: 'locked',
      grossUsd: 100,
      platformFeeUsd: 12,
      providerPayoutUsd: 88,
      slaVerified: false,
    },
  ];

  const baseMicro = SEED_MICROPAYMENTS[0];
  const sampleMicropayments: MicropaymentReceipt[] = [
    {
      ...baseMicro,
      id: 'mpy-1',
      protocol: 'MPP',
      amountUsd: 0.12,
      status: 'settled',
      timestamp: '2026-10-20T09:00:00Z',
    },
    {
      ...baseMicro,
      id: 'mpy-2',
      protocol: 'x402',
      amountUsd: 0.08,
      status: 'rejected',
      timestamp: '2026-10-21T09:00:00Z',
    },
    {
      ...baseMicro,
      id: 'mpy-3',
      protocol: 'x402',
      amountUsd: 0.05,
      status: 'settled',
      timestamp: '2026-11-12T09:00:00Z',
    },
    {
      ...baseMicro,
      id: 'mpy-4',
      protocol: 'MPP',
      amountUsd: 0.15,
      status: 'settled',
      timestamp: '2026-11-18T09:00:00Z',
    },
  ];

  const series = buildMonthlyOperationalBurnSeries(
    sampleSettlements,
    sampleMicropayments,
    3,
    '2026-11-22T23:00:00Z',
  );

  assert.equal(series.length, 3);
  assert.deepEqual(
    series.map((p) => p.monthKey),
    ['2026-09', '2026-10', '2026-11'],
  );

  // Sep has zero activity (gap-filled)
  assert.equal(series[0].totalBurnUsd, 0);
  assert.equal(series[0].cumulativeBurnUsd, 0);

  // Oct excludes refunded ($250) and rejected ($0.08)
  assert.equal(series[1].escrowSettledUsd, 400);
  assert.equal(series[1].totalEscrowUsd, 400);
  assert.equal(series[1].mppSpendUsd, 0.12);
  assert.equal(series[1].x402SpendUsd, 0);
  assert.equal(series[1].totalBurnUsd, 400.12);

  // Nov includes settled ($500) + locked ($100) + MPP ($0.15) + x402 ($0.05)
  assert.equal(series[2].escrowSettledUsd, 500);
  assert.equal(series[2].escrowLockedUsd, 100);
  assert.equal(series[2].totalEscrowUsd, 600);
  assert.equal(series[2].totalMicropaymentsUsd, 0.2);
  assert.equal(series[2].totalBurnUsd, 600.2);
  assert.equal(series[2].cumulativeBurnUsd, 1000.32);

  const summary = summarizeOperationalBurn(series);
  assert.equal(summary.totalEscrowUsd, 1000);
  assert.equal(summary.totalMicropaymentsUsd, 0.32);
  assert.equal(summary.totalBurnUsd, 1000.32);
  assert.equal(summary.peakMonthLabel, "Nov '26");
  assert.equal(summary.peakMonthBurnUsd, 600.2);
  assert.equal(summary.momBurnDeltaPct, 50.0);
  assert.equal(summary.annualizedRunRateUsd, 7202.4);
  assert.equal(summary.escrowTxCount, 3);
  assert.equal(summary.micropaymentTxCount, 3);
});

test('buildMonthlyOperationalBurnSeries handles full seed dataset and empty datasets cleanly', () => {
  const series6m = buildMonthlyOperationalBurnSeries(SEED_SETTLEMENTS, SEED_MICROPAYMENTS, 6);
  assert.equal(series6m.length, 6);
  const summary6m = summarizeOperationalBurn(series6m);
  assert.ok(summary6m.totalEscrowUsd > 0);
  assert.ok(summary6m.totalMicropaymentsUsd > 0);
  assert.equal(
    summary6m.totalBurnUsd,
    Math.round((summary6m.totalEscrowUsd + summary6m.totalMicropaymentsUsd) * 10_000) / 10_000,
  );

  // Empty dataset has zero NaNs and safe fallback values
  const emptySeries = buildMonthlyOperationalBurnSeries([], [], 3, '2026-11-22T00:00:00Z');
  assert.equal(emptySeries.length, 3);
  const emptySummary = summarizeOperationalBurn(emptySeries);
  assert.equal(emptySummary.totalBurnUsd, 0);
  assert.equal(emptySummary.avgMonthlyBurnUsd, 0);
  assert.equal(emptySummary.momBurnDeltaPct, null);
  assert.equal(emptySummary.annualizedRunRateUsd, 0);
  assert.equal(emptySummary.peakMonthLabel, '—');
});
