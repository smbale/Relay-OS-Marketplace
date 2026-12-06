import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_MICROPAYMENTS, SEED_SETTLEMENTS } from '../data/seedData';
import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import { computeSettlementMetricsSummary } from './settlementSummary';

test('computeSettlementMetricsSummary accurately totals locked escrow, settled micropayments, and active settlements', () => {
  const settlements: SettlementRecord[] = [
    {
      id: 'stl-1',
      taskId: 'dsp-1',
      taskTitle: 'SOC2 Control Sampling',
      agentName: 'Veritas SOC2 Auditor',
      provider: 'Veritas',
      vertical: 'Compliance & Audit',
      grossUsd: 120.5,
      platformFeeUsd: 14.46,
      providerPayoutUsd: 106.04,
      status: 'locked',
      settledAt: '2026-11-22T10:00:00Z',
      slaVerified: false,
    },
    {
      id: 'stl-2',
      taskId: 'dsp-2',
      taskTitle: 'Cloud FinOps Sweep',
      agentName: 'LedgerHawk Cloud FinOps',
      provider: 'LedgerHawk',
      vertical: 'FinOps & Treasury',
      grossUsd: 80.25,
      platformFeeUsd: 9.63,
      providerPayoutUsd: 70.62,
      status: 'locked',
      settledAt: '2026-11-22T12:00:00Z',
      slaVerified: false,
    },
    {
      id: 'stl-3',
      taskId: 'dsp-3',
      taskTitle: 'MSA Redline Pass',
      agentName: 'Covenant MSA Redliner',
      provider: 'Covenant',
      vertical: 'Legal & Contracts',
      grossUsd: 250.0,
      platformFeeUsd: 30.0,
      providerPayoutUsd: 220.0,
      status: 'settled',
      settledAt: '2026-11-21T09:00:00Z',
      slaVerified: true,
    },
    {
      id: 'stl-4',
      taskId: 'dsp-4',
      taskTitle: 'Rejected Filing',
      agentName: 'Harborline Customs Broker',
      provider: 'Harborline',
      vertical: 'Supply Chain',
      grossUsd: 95.0,
      platformFeeUsd: 0,
      providerPayoutUsd: 0,
      status: 'refunded',
      settledAt: '2026-11-20T09:00:00Z',
      slaVerified: false,
    },
  ];

  const baseHeaders = SEED_MICROPAYMENTS[0].headers;

  const micropayments: MicropaymentReceipt[] = [
    {
      id: 'mpy-1',
      protocol: 'MPP',
      rail: 'stripe-tempo-usdc',
      network: 'Tempo Mainnet',
      asset: 'USDC',
      agentId: 'ag-1',
      agentName: 'Veritas SOC2 Auditor',
      provider: 'Veritas',
      vertical: 'Compliance & Audit',
      mcpServerId: 'mcp-1',
      mcpServerSlug: 'mcp-sec-edgar',
      toolName: 'fetch_10k_risk_factors',
      amountUsd: 0.025,
      atomicUnits: '25000',
      challengeId: 'ch-1',
      transactionRef: 'tx-1',
      status: 'settled',
      latencyMs: 140,
      timestamp: '2026-11-22T11:00:00Z',
      headers: baseHeaders,
    },
    {
      id: 'mpy-2',
      protocol: 'x402',
      rail: 'base-usdc',
      network: 'Base Mainnet',
      asset: 'USDC',
      agentId: 'ag-2',
      agentName: 'LedgerHawk Cloud FinOps',
      provider: 'LedgerHawk',
      vertical: 'FinOps & Treasury',
      mcpServerId: 'mcp-2',
      mcpServerSlug: 'mcp-aws-cost-explorer',
      toolName: 'get_anomaly_breakdown',
      amountUsd: 0.045,
      atomicUnits: '45000',
      challengeId: 'ch-2',
      transactionRef: 'tx-2',
      status: 'settled',
      latencyMs: 120,
      timestamp: '2026-11-22T11:30:00Z',
      headers: baseHeaders,
    },
    {
      id: 'mpy-3',
      protocol: 'MPP',
      rail: 'stripe-tempo-usdc',
      network: 'Tempo Mainnet',
      asset: 'USDC',
      agentId: 'ag-2',
      agentName: 'LedgerHawk Cloud FinOps',
      provider: 'LedgerHawk',
      vertical: 'FinOps & Treasury',
      mcpServerId: 'mcp-2',
      mcpServerSlug: 'mcp-aws-cost-explorer',
      toolName: 'commit_savings_plan_rebalance',
      amountUsd: 0.5,
      atomicUnits: '500000',
      challengeId: 'ch-3',
      transactionRef: 'tx-3',
      status: 'rejected',
      latencyMs: 90,
      timestamp: '2026-11-22T11:45:00Z',
      headers: baseHeaders,
    },
  ];

  const summary = computeSettlementMetricsSummary(settlements, micropayments);

  assert.equal(summary.totalEscrowLockedUsd, 200.75);
  assert.equal(summary.activeSettlementCount, 2);
  assert.equal(summary.settledSettlementCount, 1);
  assert.equal(summary.refundedSettlementCount, 1);
  assert.equal(summary.totalSettlementCount, 4);
  assert.equal(summary.settledGrossUsd, 250);
  assert.equal(summary.platformFeesUsd, 30);
  assert.equal(summary.providerPayoutsUsd, 220);

  // Rejected micropayment ($0.50) must be excluded from spend
  assert.equal(summary.totalMicropaymentSpendUsd, 0.07);
  assert.equal(summary.settledMicropaymentCount, 2);
  assert.equal(summary.mppCallCount, 1);
  assert.equal(summary.x402CallCount, 1);
  assert.equal(summary.mppSpendUsd, 0.025);
  assert.equal(summary.x402SpendUsd, 0.045);
});

test('computeSettlementMetricsSummary reconciles seed data and handles empty arrays cleanly', () => {
  const seedSummary = computeSettlementMetricsSummary(SEED_SETTLEMENTS, SEED_MICROPAYMENTS);
  assert.ok(seedSummary.totalEscrowLockedUsd > 0);
  assert.ok(seedSummary.totalMicropaymentSpendUsd > 0);
  assert.ok(seedSummary.activeSettlementCount > 0);
  assert.equal(
    seedSummary.activeSettlementCount +
      seedSummary.settledSettlementCount +
      seedSummary.refundedSettlementCount,
    SEED_SETTLEMENTS.length,
  );

  const emptySummary = computeSettlementMetricsSummary([], []);
  assert.equal(emptySummary.totalEscrowLockedUsd, 0);
  assert.equal(emptySummary.totalMicropaymentSpendUsd, 0);
  assert.equal(emptySummary.activeSettlementCount, 0);
  assert.equal(emptySummary.settledMicropaymentCount, 0);
});
