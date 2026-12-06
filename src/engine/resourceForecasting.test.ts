import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEED_AGENTS,
  SEED_SETTLEMENTS,
  SEED_TASKS,
} from '../data/seedData';
import { buildResourceForecast } from './resourceForecasting';

test('buildResourceForecast produces a 7-day chronological forecast grounded in seed capacity and pending tasks', () => {
  const forecast = buildResourceForecast(SEED_AGENTS, SEED_TASKS, SEED_SETTLEMENTS);

  assert.equal(forecast.days.length, 7);
  assert.ok(forecast.currentOnlineCapacitySlots > 0);
  assert.ok(forecast.totalPredictedComputeUsd > 0);
  assert.ok(forecast.peakUtilizationPct > 0);
  assert.equal(forecast.constrainedAgents.length, SEED_AGENTS.length);

  for (let i = 1; i < forecast.days.length; i++) {
    assert.ok(
      forecast.days[i].dateKey > forecast.days[i - 1].dateKey,
      'Forecast dates must be strictly increasing',
    );
  }
});

test('spinning up an agent instance immediately raises capacity and lowers peak utilization', () => {
  const baseline = buildResourceForecast(SEED_AGENTS, SEED_TASKS, SEED_SETTLEMENTS);
  const topConstrained = baseline.constrainedAgents[0];
  assert.ok(topConstrained);

  // Simulate preemptive spin-up (+1 maxConcurrency, ensure online)
  const scaledAgents = SEED_AGENTS.map((agent) =>
    agent.id === topConstrained.agentId
      ? {
          ...agent,
          availability: 'online' as const,
          maxConcurrency: agent.maxConcurrency + 1,
        }
      : agent,
  );

  const afterScale = buildResourceForecast(scaledAgents, SEED_TASKS, SEED_SETTLEMENTS);

  assert.equal(
    afterScale.peakDemandSlots,
    baseline.peakDemandSlots,
    'Predicted demand must remain independent of added fleet capacity',
  );
  assert.ok(
    afterScale.currentOnlineCapacitySlots > baseline.currentOnlineCapacitySlots,
    'Online capacity slots should increase after spin-up',
  );
  assert.ok(
    afterScale.peakUtilizationPct < baseline.peakUtilizationPct,
    'Peak utilization should strictly decrease after capacity expansion',
  );
  assert.ok(
    afterScale.maxRecommendedSpinUps < baseline.maxRecommendedSpinUps ||
      baseline.maxRecommendedSpinUps === 0,
    'Recommended spin-ups should strictly decrease after scaling',
  );
});

test('buildResourceForecast supports vertical filtering and empty datasets safely', () => {
  const finops = buildResourceForecast(SEED_AGENTS, SEED_TASKS, SEED_SETTLEMENTS, {
    vertical: 'FinOps & Treasury',
  });
  assert.equal(finops.days.length, 7);
  assert.ok(
    finops.constrainedAgents.every((agent) => agent.vertical === 'FinOps & Treasury'),
  );

  const empty = buildResourceForecast([], [], []);
  assert.equal(empty.days.length, 7);
  assert.equal(empty.currentOnlineCapacitySlots, 0);
  assert.equal(empty.peakUtilizationPct, 0);
  assert.equal(empty.constrainedAgents.length, 0);
});
