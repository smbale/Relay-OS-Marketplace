import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEED_AGENTS,
  SEED_MICROPAYMENTS,
  SEED_SETTLEMENTS,
  SEED_TASKS,
} from '../data/seedData';
import { buildAgentProfitabilityAnalysis } from './agentProfitability';

test('buildAgentProfitabilityAnalysis computes base rate, actual compute, and platform fees across seed agents', () => {
  const analysis = buildAgentProfitabilityAnalysis(
    SEED_AGENTS,
    SEED_SETTLEMENTS,
    SEED_TASKS,
    SEED_MICROPAYMENTS,
  );

  assert.equal(analysis.rows.length, SEED_AGENTS.length);
  assert.ok(analysis.mostEfficientAgent, 'Should identify a most cost-efficient agent');
  assert.ok(analysis.totalProcurementSpendUsd > 0, 'Total procurement spend should be positive');
  assert.ok(analysis.totalPlatformFeesUsd > 0, 'Total platform fees should be positive');

  for (const row of analysis.rows) {
    assert.ok(row.baseRateUsd > 0);
    assert.ok(row.actualComputeCostUsd > 0);
    assert.ok(row.platformFeeUsd > 0);
    assert.equal(
      row.totalUnitCostUsd,
      Math.round((row.baseRateUsd + row.actualComputeCostUsd + row.platformFeeUsd) * 100) /
        100,
    );
    assert.ok(row.costEfficiencyScore >= 1 && row.costEfficiencyScore <= 99);
  }
});

test('buildAgentProfitabilityAnalysis filters by vertical and respects sort order', () => {
  const finops = buildAgentProfitabilityAnalysis(
    SEED_AGENTS,
    SEED_SETTLEMENTS,
    SEED_TASKS,
    SEED_MICROPAYMENTS,
    { vertical: 'FinOps & Treasury', sortBy: 'lowest-cost' },
  );

  assert.ok(finops.rows.length > 0);
  assert.ok(finops.rows.every((row) => row.vertical === 'FinOps & Treasury'));

  const byCost = buildAgentProfitabilityAnalysis(
    SEED_AGENTS,
    SEED_SETTLEMENTS,
    SEED_TASKS,
    SEED_MICROPAYMENTS,
    { sortBy: 'lowest-cost' },
  );
  for (let i = 1; i < byCost.rows.length; i++) {
    assert.ok(
      byCost.rows[i - 1].totalUnitCostUsd <= byCost.rows[i].totalUnitCostUsd,
      'Rows should be sorted ascending by totalUnitCostUsd',
    );
  }

  const byMargin = buildAgentProfitabilityAnalysis(
    SEED_AGENTS,
    SEED_SETTLEMENTS,
    SEED_TASKS,
    SEED_MICROPAYMENTS,
    { sortBy: 'highest-margin' },
  );
  for (let i = 1; i < byMargin.rows.length; i++) {
    assert.ok(
      byMargin.rows[i - 1].netMarginPct >= byMargin.rows[i].netMarginPct,
      'Rows should be sorted descending by netMarginPct',
    );
  }
});

test('buildAgentProfitabilityAnalysis handles empty datasets gracefully', () => {
  const empty = buildAgentProfitabilityAnalysis([], [], [], []);
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.mostEfficientAgent, null);
  assert.equal(empty.totalProcurementSpendUsd, 0);
  assert.equal(empty.avgComputeSharePct, 0);
});
