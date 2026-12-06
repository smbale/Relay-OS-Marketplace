import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_AGENTS, SEED_SETTLEMENTS, SEED_TASKS } from '../data/seedData';
import type { DispatchTask, SettlementRecord } from '../types/marketplace';
import { computeTaskPerformance, formatCompletionDuration } from './taskPerformance';

test('formatCompletionDuration formats seconds, minutes, hours, and null cleanly', () => {
  assert.equal(formatCompletionDuration(null), '—');
  assert.equal(formatCompletionDuration(0), '0s');
  assert.equal(formatCompletionDuration(42.4), '42s');
  assert.equal(formatCompletionDuration(134), '2m 14s');
  assert.equal(formatCompletionDuration(3725), '1h 02m');
});

test('computeTaskPerformance calculates exact 30-day average completion time and success rate', () => {
  const referenceDate = new Date('2026-11-23T00:00:00Z');

  const tasks: DispatchTask[] = [
    {
      ...SEED_TASKS[0],
      id: 't-ok-1',
      state: 'completed',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:02:00Z', // 120s
      slaMet: true,
    },
    {
      ...SEED_TASKS[0],
      id: 't-ok-2',
      state: 'completed',
      createdAt: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-10T10:01:00Z', // 60s
      slaMet: false,
    },
    {
      ...SEED_TASKS[0],
      id: 't-fail-1',
      state: 'failed',
      createdAt: '2026-11-15T10:00:00Z',
      updatedAt: '2026-11-15T10:00:40Z',
      slaMet: false,
    },
    {
      ...SEED_TASKS[0],
      id: 't-active-1',
      state: 'working',
      createdAt: '2026-11-22T10:00:00Z',
      updatedAt: '2026-11-22T10:05:00Z',
      slaMet: true,
    },
    // Prior 30-day window (35 days ago) — excluded from current 30d, used for delta
    {
      ...SEED_TASKS[0],
      id: 't-prev-1',
      state: 'completed',
      createdAt: '2026-10-15T10:00:00Z',
      updatedAt: '2026-10-15T10:01:40Z', // 100s
      slaMet: true,
    },
    {
      ...SEED_TASKS[0],
      id: 't-prev-2',
      state: 'canceled',
      createdAt: '2026-10-14T10:00:00Z',
      updatedAt: '2026-10-14T10:00:30Z',
      slaMet: false,
    },
  ];

  const metrics = computeTaskPerformance(tasks, [], SEED_AGENTS, { referenceDate });

  // Current 30d: 2 succeeded (120s, 60s -> avg 90s), 1 failed -> 66.7% success rate; 1 in-progress excluded
  assert.equal(metrics.succeededCount, 2);
  assert.equal(metrics.failedOrRefundedCount, 1);
  assert.equal(metrics.finalizedCount, 3);
  assert.equal(metrics.inProgressCount, 1);
  assert.equal(metrics.avgCompletionTimeSec, 90);
  assert.equal(metrics.avgCompletionTimeFormatted, '1m 30s');
  assert.equal(metrics.successRatePct, 66.7);
  assert.equal(metrics.slaVerifiedRatePct, 50);

  // Prior 30d: 1 succeeded (100s), 1 canceled -> 50% success rate
  assert.equal(metrics.prevAvgCompletionTimeSec, 100);
  assert.equal(metrics.prevSuccessRatePct, 50);
  assert.equal(metrics.completionTimeDeltaSec, -10);
  assert.equal(metrics.successRateDeltaPct, 16.7);
});

test('computeTaskPerformance deduplicates tasks against settlements and handles seed + empty datasets', () => {
  // Live task transition overrides matching locked settlement record
  const liveOverrideTask: DispatchTask = {
    ...SEED_TASKS[0],
    id: 'dsp-9042',
    state: 'completed',
    createdAt: '2026-11-22T22:18:00Z',
    updatedAt: '2026-11-22T22:20:00Z', // 120s
    slaMet: true,
  };
  const staleSettlement: SettlementRecord = {
    ...SEED_SETTLEMENTS[0],
    taskId: 'dsp-9042',
    status: 'locked',
    settledAt: '2026-11-22T22:18:00Z',
  };

  const overridden = computeTaskPerformance([liveOverrideTask], [staleSettlement], SEED_AGENTS);
  assert.equal(overridden.succeededCount, 1);
  assert.equal(overridden.inProgressCount, 0);
  assert.equal(overridden.avgCompletionTimeSec, 120);
  assert.equal(overridden.successRatePct, 100);

  // Full seed dataset reconciles cleanly without NaN
  const seedMetrics = computeTaskPerformance(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS);
  assert.equal(seedMetrics.windowDays, 30);
  assert.ok(seedMetrics.finalizedCount > 0);
  assert.ok(seedMetrics.succeededCount > 0);
  assert.ok(
    seedMetrics.avgCompletionTimeSec !== null &&
      Number.isFinite(seedMetrics.avgCompletionTimeSec) &&
      seedMetrics.avgCompletionTimeSec > 0,
  );
  assert.ok(
    seedMetrics.successRatePct !== null &&
      seedMetrics.successRatePct >= 0 &&
      seedMetrics.successRatePct <= 100,
  );

  // Empty dataset returns safe null metrics and "—"
  const empty = computeTaskPerformance([], [], []);
  assert.equal(empty.finalizedCount, 0);
  assert.equal(empty.avgCompletionTimeSec, null);
  assert.equal(empty.avgCompletionTimeFormatted, '—');
  assert.equal(empty.successRatePct, null);
  assert.equal(empty.slaVerifiedRatePct, null);
});
