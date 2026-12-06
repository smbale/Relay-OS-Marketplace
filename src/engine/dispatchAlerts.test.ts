import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ALERT_THRESHOLDS,
  evaluateTaskThresholdAlert,
  summarizeDispatchAlerts,
} from './dispatchAlerts.ts';
import type { AgentListing, DispatchTask, ProtocolTraceEvent } from '../types/marketplace';
import { SEED_AGENTS } from '../data/seedData.ts';

function makeTask(overrides: Partial<DispatchTask> = {}): DispatchTask {
  return {
    id: 'dsp-test-1',
    title: 'Enterprise Treasury Sweep',
    objective: 'Reconcile intraday Stripe ledger payouts across regions.',
    vertical: 'FinOps & Treasury',
    state: 'working',
    slaTier: 'priority',
    primaryAgentId: 'agt-ledgerhawk-finops',
    primaryAgentName: 'LedgerHawk Cloud FinOps',
    delegatedAgentIds: [],
    mcpServerIds: ['mcp-stripe-ledger'],
    createdAt: '2026-11-22T22:00:00Z',
    updatedAt: '2026-11-22T22:05:00Z',
    surgeMultiplier: 1.0,
    escrowUsd: 120,
    platformFeeUsd: 14.4,
    providerPayoutUsd: 105.6,
    progressPct: 50,
    slaMet: true,
    ...overrides,
  };
}

function makeTrace(taskId: string, durationMs: number): ProtocolTraceEvent {
  return {
    id: `trc-${taskId}-${durationMs}`,
    taskId,
    timestamp: '2026-11-22T22:02:00Z',
    protocol: 'MCP',
    direction: 'outbound',
    method: 'tools/call',
    source: 'LedgerHawk Cloud FinOps',
    target: 'mcp-stripe-ledger',
    statusCode: 'OK',
    durationMs,
    payload: {},
  };
}

describe('Dispatch Threshold Alert System', () => {
  it('remains normal when latency is <= 500ms and SLA compliance is >= 95%', () => {
    const agent = SEED_AGENTS.find((a) => a.id === 'agt-ledgerhawk-finops');
    const task = makeTask({ responseLatencyMs: 500, slaCompliancePct: 95.0 });
    const alert = evaluateTaskThresholdAlert(task, agent, [makeTrace(task.id, 500)]);

    assert.equal(alert.triggered, false);
    assert.equal(alert.severity, 'normal');
    assert.equal(alert.latencyBreached, false);
    assert.equal(alert.slaBreached, false);
    assert.equal(alert.reasons.length, 0);
  });

  it('triggers orange alert when trace or task response latency exceeds 500ms', () => {
    const agent = SEED_AGENTS.find((a) => a.id === 'agt-ledgerhawk-finops');
    const task = makeTask({ id: 'dsp-slow' });
    const alert = evaluateTaskThresholdAlert(task, agent, [
      makeTrace('dsp-slow', 180),
      makeTrace('dsp-slow', 642),
    ]);

    assert.equal(alert.triggered, true);
    assert.equal(alert.severity, 'orange');
    assert.equal(alert.latencyBreached, true);
    assert.equal(alert.slaBreached, false);
    assert.equal(alert.responseLatencyMs, 642);
    assert.match(alert.badgeLabel, /642ms/);
  });

  it('triggers orange alert when SLA compliance drops below 95%', () => {
    const lowSlaAgent: AgentListing = {
      ...SEED_AGENTS[0],
      id: 'agt-degraded',
      slaCompliancePct: 93.2,
    };
    const task = makeTask({ id: 'dsp-sla-drop', primaryAgentId: 'agt-degraded' });
    const alert = evaluateTaskThresholdAlert(task, lowSlaAgent, [makeTrace('dsp-sla-drop', 140)]);

    assert.equal(alert.triggered, true);
    assert.equal(alert.severity, 'orange');
    assert.equal(alert.latencyBreached, false);
    assert.equal(alert.slaBreached, true);
    assert.equal(alert.slaCompliancePct, 93.2);
    assert.match(alert.badgeLabel, /93\.2%/);
  });

  it('combines both reasons when latency > 500ms and SLA < 95%', () => {
    const task = makeTask({
      id: 'dsp-both',
      responseLatencyMs: 785,
      slaCompliancePct: 91.5,
    });
    const alert = evaluateTaskThresholdAlert(task, undefined, [], DEFAULT_ALERT_THRESHOLDS);

    assert.equal(alert.triggered, true);
    assert.equal(alert.severity, 'orange');
    assert.equal(alert.latencyBreached, true);
    assert.equal(alert.slaBreached, true);
    assert.equal(alert.reasons.length, 2);
    assert.match(alert.badgeLabel, /785ms/);
    assert.match(alert.badgeLabel, /91\.5%/);
  });

  it('summarizes queue alerts accurately and respects custom thresholds', () => {
    const tasks = [
      makeTask({ id: 't-ok', responseLatencyMs: 140, slaCompliancePct: 99.1 }),
      makeTask({ id: 't-lat', responseLatencyMs: 620, slaCompliancePct: 98.5 }),
      makeTask({ id: 't-sla', responseLatencyMs: 190, slaCompliancePct: 92.4 }),
    ];

    const defaultSummary = summarizeDispatchAlerts(tasks, SEED_AGENTS, []);
    assert.equal(defaultSummary.totalAlertCount, 2);
    assert.equal(defaultSummary.latencyBreachCount, 1);
    assert.equal(defaultSummary.slaBreachCount, 1);
    assert.equal(defaultSummary.alertsByTaskId['t-ok'].triggered, false);
    assert.equal(defaultSummary.alertsByTaskId['t-lat'].severity, 'orange');
    assert.equal(defaultSummary.alertsByTaskId['t-sla'].severity, 'orange');

    const strictSummary = summarizeDispatchAlerts(tasks, SEED_AGENTS, [], {
      maxLatencyMs: 120,
      minSlaCompliancePct: 95,
    });
    assert.equal(strictSummary.totalAlertCount, 3);
    assert.equal(strictSummary.latencyBreachCount, 3);
  });
});
