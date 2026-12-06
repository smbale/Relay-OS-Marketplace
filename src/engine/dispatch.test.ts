import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTaskLifecycle,
  buildSettlementCsv,
  calculateEscrowSplit,
  calculateEstimatedDispatchCost,
  calculateSurgeMultiplier,
  rankAgentCandidates,
  validateAgentRegistration,
  validateDispatchRequest,
} from './dispatch';
import { SEED_AGENTS, SEED_MCP_SERVERS, SEED_SETTLEMENTS, SEED_TASKS } from '../data/seedData';
import type { DispatchRequestInput } from '../types/marketplace';

test('calculateSurgeMultiplier increases with vertical fleet utilization', () => {
  const lowUtilSurge = calculateSurgeMultiplier(SEED_AGENTS, 'Clinical & Life Sciences');
  assert.equal(lowUtilSurge, 1.0);

  const highUtilSurge = calculateSurgeMultiplier(SEED_AGENTS, 'FinOps & Treasury');
  // LedgerHawk has 6/8 active (0.75 utilization), Quorum is offline -> 0.75 maps to 1.35x
  assert.equal(highUtilSurge, 1.35);
});

test('calculateEscrowSplit enforces 12% platform fee and exact cent balance', () => {
  const split = calculateEscrowSplit(125.5);
  assert.equal(split.grossUsd, 125.5);
  assert.equal(split.platformFeeUsd, 15.06);
  assert.equal(split.providerPayoutUsd, 110.44);
  assert.equal(Math.round((split.platformFeeUsd + split.providerPayoutUsd) * 100), 12550);
});

test('rankAgentCandidates ranks eligible matching vertical agents above ineligible ones', () => {
  const req: DispatchRequestInput = {
    title: 'SOC2 Vendor Review',
    objective: 'Verify AICPA CC6 controls against uploaded evidence bundle',
    vertical: 'Compliance & Audit',
    requiredMcpServerIds: ['mcp-sec-edgar'],
    requiredCompliance: ['SOC2-Type2', 'Zero-Data-Retention'],
    slaTier: 'standard',
    maxBudgetUsd: 150,
    requireHumanApproval: false,
  };

  const quotes = rankAgentCandidates(SEED_AGENTS, req, SEED_MCP_SERVERS);
  assert.equal(quotes[0].agent.id, 'agt-veritas-soc2');
  assert.equal(quotes[0].eligible, true);

  // Meridian lacks Zero-Data-Retention so it must be marked ineligible
  const meridianQuote = quotes.find((q) => q.agent.id === 'agt-meridian-iso');
  assert.ok(meridianQuote);
  assert.equal(meridianQuote.eligible, false);
  assert.ok(meridianQuote.ineligibleReason?.includes('Zero-Data-Retention'));
});

test('rankAgentCandidates excludes agents when required MCP server is disconnected', () => {
  const disconnectedServers = SEED_MCP_SERVERS.map((s) =>
    s.id === 'mcp-sec-edgar' ? { ...s, status: 'disconnected' as const } : s,
  );
  const req: DispatchRequestInput = {
    title: 'SOC2 Vendor Review',
    objective: 'Verify AICPA CC6 controls against uploaded evidence bundle',
    vertical: 'Compliance & Audit',
    requiredMcpServerIds: ['mcp-sec-edgar'],
    requiredCompliance: ['SOC2-Type2'],
    slaTier: 'standard',
    maxBudgetUsd: 200,
    requireHumanApproval: false,
  };
  const quotes = rankAgentCandidates(SEED_AGENTS, req, disconnectedServers);
  const veritas = quotes.find((q) => q.agent.id === 'agt-veritas-soc2');
  assert.ok(veritas);
  assert.equal(veritas.eligible, false);
});

test('advanceTaskLifecycle approves HITL gate, emits MCP + A2A traces, and settles escrow', () => {
  const hitlTask = SEED_TASKS.find((t) => t.state === 'input-required');
  assert.ok(hitlTask);

  const result = advanceTaskLifecycle(hitlTask, 'approve-hitl', '2026-11-22T22:45:00Z');
  assert.equal(result.task.state, 'completed');
  assert.equal(result.task.progressPct, 100);
  assert.equal(result.task.hitlGate?.decision, 'approved');
  assert.equal(result.newTraces.length, 2);
  assert.equal(result.newTraces[0].protocol, 'MCP');
  assert.equal(result.newTraces[1].protocol, 'A2A');
  assert.equal(result.settlementUpdate?.status, 'settled');
  assert.equal(result.settlementUpdate?.providerPayoutUsd, hitlTask.providerPayoutUsd);
});

test('advanceTaskLifecycle rejects HITL gate safely and refunds escrow', () => {
  const hitlTask = SEED_TASKS.find((t) => t.state === 'input-required');
  assert.ok(hitlTask);

  const result = advanceTaskLifecycle(hitlTask, 'reject-hitl', '2026-11-22T22:46:00Z');
  assert.equal(result.task.state, 'canceled');
  assert.equal(result.task.hitlGate?.decision, 'rejected');
  assert.equal(result.settlementUpdate?.status, 'refunded');
  assert.equal(result.settlementUpdate?.providerPayoutUsd, 0);
});

test('validateDispatchRequest and validateAgentRegistration reject empty invalid forms', () => {
  const badReq = validateDispatchRequest({
    title: 'Hi',
    objective: 'Short',
    vertical: 'Compliance & Audit',
    requiredMcpServerIds: [],
    requiredCompliance: [],
    slaTier: 'standard',
    maxBudgetUsd: 10,
    requireHumanApproval: false,
  });
  assert.equal(badReq.valid, false);
  assert.ok(badReq.errors.title);
  assert.ok(badReq.errors.objective);
  assert.ok(badReq.errors.maxBudgetUsd);

  const badAgent = validateAgentRegistration({
    name: '',
    provider: '',
    vertical: 'Legal & Contracts',
    endpointUrl: 'http://insecure.local',
    summary: '',
    skillName: '',
    skillDescription: '',
    baseTaskRateUsd: '2',
    maxConcurrency: '0',
    compliance: [],
    supportedMcpServerIds: [],
  });
  assert.equal(badAgent.valid, false);
  assert.ok(badAgent.errors.name);
  assert.ok(badAgent.errors.endpointUrl);
  assert.ok(badAgent.errors.baseTaskRateUsd);
});

test('buildSettlementCsv produces valid header and rows', () => {
  const csv = buildSettlementCsv(SEED_SETTLEMENTS);
  const lines = csv.split('\n');
  assert.equal(lines.length, SEED_SETTLEMENTS.length + 1);
  assert.ok(lines[0].startsWith('Settlement ID,Task ID,Task Title'));
});

test('calculateEstimatedDispatchCost itemizes agent rate, SLA multiplier, surge pricing, and matches quote total', () => {
  const finopsAgent = SEED_AGENTS.find((a) => a.id === 'agt-ledgerhawk-finops');
  assert.ok(finopsAgent);

  const req: DispatchRequestInput = {
    title: 'GPU Spend Rebalance',
    objective: 'Rebalance prod GPU cluster reservations across US-East accounts',
    vertical: 'FinOps & Treasury',
    requiredMcpServerIds: ['mcp-aws-cost'],
    requiredCompliance: ['SOC2-Type2'],
    slaTier: 'priority',
    maxBudgetUsd: 180,
    requireHumanApproval: true,
  };

  const surge = calculateSurgeMultiplier(SEED_AGENTS, 'FinOps & Treasury'); // 1.35x
  const quotes = rankAgentCandidates(SEED_AGENTS, req, SEED_MCP_SERVERS);
  const quote = quotes.find((q) => q.agent.id === finopsAgent.id);
  assert.ok(quote);

  const est = calculateEstimatedDispatchCost(finopsAgent, 'priority', surge, 180);
  // LedgerHawk: base 55 + compute 12 = 67; * 1.25 (priority) = 83.75; * 1.35 (surge) = 113.06
  assert.equal(est.baseSubtotalUsd, 67);
  assert.equal(est.slaMultiplier, 1.25);
  assert.equal(est.slaPremiumUsd, 16.75);
  assert.equal(est.surgeMultiplier, 1.35);
  assert.equal(est.surgeDeltaUsd, 29.31);
  assert.equal(est.totalEstimatedUsd, 113.06);
  assert.equal(est.totalEstimatedUsd, quote.quotedTotalUsd);
  assert.equal(
    Math.round((est.baseSubtotalUsd + est.slaPremiumUsd + est.surgeDeltaUsd) * 100),
    Math.round(est.totalEstimatedUsd * 100),
  );
  assert.equal(est.withinBudget, true);
  assert.equal(est.budgetDeltaUsd, 66.94);
});

test('calculateEstimatedDispatchCost flags over-budget mission-critical dispatches accurately', () => {
  const finopsAgent = SEED_AGENTS.find((a) => a.id === 'agt-ledgerhawk-finops');
  assert.ok(finopsAgent);

  // 67 * 1.55 * 1.35 = 140.20 > 120 budget
  const est = calculateEstimatedDispatchCost(finopsAgent, 'mission-critical', 1.35, 120);
  assert.equal(est.totalEstimatedUsd, 140.2);
  assert.equal(est.withinBudget, false);
  assert.equal(est.budgetDeltaUsd, -20.2);
});
