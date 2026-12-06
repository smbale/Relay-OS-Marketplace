import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_AGENTS, SEED_SETTLEMENTS, SEED_TASKS } from '../data/seedData';
import { buildTaskPerformanceDashboard } from './taskPerformanceMetrics';

test('buildTaskPerformanceDashboard computes duration, success rate trends, and SLA adherence on seed data', () => {
  const data = buildTaskPerformanceDashboard(
    SEED_TASKS,
    SEED_SETTLEMENTS,
    SEED_AGENTS,
    { timeframe: 'all' },
  );

  assert.ok(data.finalizedCount > 0, 'Should have finalized dispatches');
  assert.ok(data.avgDurationSec !== null && data.avgDurationSec > 0);
  assert.ok(data.p95DurationSec !== null && data.p95DurationSec >= data.avgDurationSec!);
  assert.ok(data.successRatePct !== null && data.successRatePct > 0 && data.successRatePct <= 100);
  assert.ok(data.slaAdherencePct !== null && data.slaAdherencePct > 0 && data.slaAdherencePct <= 100);
  assert.ok(data.trendSeries.length >= 4, 'All-time view should produce multi-month trend buckets');
  assert.equal(data.agentRows.length, SEED_AGENTS.length);
});

test('buildTaskPerformanceDashboard supports timeframe switching (30d vs 90d vs all), vertical filtering, and sorting', () => {
  const allData = buildTaskPerformanceDashboard(
    SEED_TASKS,
    SEED_SETTLEMENTS,
    SEED_AGENTS,
    { timeframe: 'all' },
  );
  const thirtyDayData = buildTaskPerformanceDashboard(
    SEED_TASKS,
    SEED_SETTLEMENTS,
    SEED_AGENTS,
    { timeframe: '30d' },
  );

  assert.ok(thirtyDayData.finalizedCount <= allData.finalizedCount);
  assert.ok(thirtyDayData.trendSeries.length >= 1);

  const complianceOnly = buildTaskPerformanceDashboard(
    SEED_TASKS,
    SEED_SETTLEMENTS,
    SEED_AGENTS,
    { vertical: 'Compliance & Audit', sortBy: 'fastest' },
  );
  assert.ok(complianceOnly.agentRows.length > 0);
  assert.ok(
    complianceOnly.agentRows.every((row) => row.vertical === 'Compliance & Audit'),
  );

  const byFastest = buildTaskPerformanceDashboard(
    SEED_TASKS,
    SEED_SETTLEMENTS,
    SEED_AGENTS,
    { sortBy: 'fastest' },
  );
  for (let i = 1; i < byFastest.agentRows.length; i++) {
    assert.ok(
      byFastest.agentRows[i - 1].avgDurationSec <= byFastest.agentRows[i].avgDurationSec,
      'Rows should be sorted ascending by avgDurationSec',
    );
  }
});

test('buildTaskPerformanceDashboard handles empty datasets without NaN or crashes', () => {
  const empty = buildTaskPerformanceDashboard([], [], []);
  assert.equal(empty.finalizedCount, 0);
  assert.equal(empty.avgDurationSec, null);
  assert.equal(empty.avgDurationFormatted, '—');
  assert.equal(empty.successRatePct, null);
  assert.equal(empty.slaAdherencePct, null);
  assert.equal(empty.trendSeries.length, 0);
  assert.equal(empty.agentRows.length, 0);
});
