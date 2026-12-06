import type {
  A2ATaskState,
  AgentListing,
  AgentRegistrationInput,
  AgentVertical,
  CandidateQuote,
  ComplianceStandard,
  DispatchRequestInput,
  DispatchTask,
  McpServer,
  ProtocolTraceEvent,
  SettlementRecord,
  SlaTier,
  ValidationResult,
} from '../types/marketplace';

export const PLATFORM_FEE_RATE = 0.12;

export const SLA_TIER_MULTIPLIER: Record<SlaTier, number> = {
  standard: 1.0,
  priority: 1.25,
  'mission-critical': 1.55,
};

export const SLA_TIER_LABELS: Record<SlaTier, string> = {
  standard: 'Standard',
  priority: 'Priority',
  'mission-critical': 'Mission-Critical',
};

export interface EstimatedCostBreakdown {
  agentId: string;
  agentName: string;
  provider: string;
  baseTaskRateUsd: number;
  estimatedComputeUsd: number;
  baseSubtotalUsd: number;
  slaTier: SlaTier;
  slaTierLabel: string;
  slaMultiplier: number;
  slaPremiumUsd: number;
  surgeMultiplier: number;
  surgeDeltaUsd: number;
  totalEstimatedUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
  maxBudgetUsd: number;
  withinBudget: boolean;
  budgetDeltaUsd: number;
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Calculates Uber-style dynamic surge pricing multiplier for a vertical
 * based on active capacity utilization among online/busy agents.
 */
export function calculateSurgeMultiplier(
  agents: AgentListing[],
  vertical: AgentVertical,
): number {
  const activeFleet = agents.filter(
    (a) => a.vertical === vertical && a.availability !== 'offline',
  );
  if (activeFleet.length === 0) {
    return 1.8;
  }

  const totalCapacity = activeFleet.reduce((sum, a) => sum + Math.max(1, a.maxConcurrency), 0);
  const totalActiveJobs = activeFleet.reduce((sum, a) => sum + a.activeJobs, 0);
  const utilization = totalActiveJobs / totalCapacity;

  if (utilization < 0.45) return 1.0;
  if (utilization < 0.65) return 1.15;
  if (utilization < 0.8) return 1.35;
  if (utilization < 0.92) return 1.6;
  return 1.85;
}

/**
 * Computes escrow breakdown (gross, 12% platform fee, 88% agent provider payout).
 */
export function calculateEscrowSplit(grossUsd: number): {
  grossUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
} {
  const gross = roundCurrency(Math.max(0, grossUsd));
  const platformFeeUsd = roundCurrency(gross * PLATFORM_FEE_RATE);
  const providerPayoutUsd = roundCurrency(gross - platformFeeUsd);
  return { grossUsd: gross, platformFeeUsd, providerPayoutUsd };
}

/**
 * Calculates an itemized pre-dispatch estimated cost preview matching rankAgentCandidates
 * cent-for-cent: (baseTaskRateUsd + estimatedComputeUsd) * slaMultiplier * surgeMultiplier.
 */
export function calculateEstimatedDispatchCost(
  agent: Pick<AgentListing, 'id' | 'name' | 'provider' | 'baseTaskRateUsd' | 'estimatedComputeUsd'>,
  slaTier: SlaTier,
  surgeMultiplier: number,
  maxBudgetUsd: number,
): EstimatedCostBreakdown {
  const baseTaskRateUsd = roundCurrency(Math.max(0, agent.baseTaskRateUsd));
  const estimatedComputeUsd = roundCurrency(Math.max(0, agent.estimatedComputeUsd));
  const baseSubtotalUsd = roundCurrency(baseTaskRateUsd + estimatedComputeUsd);

  const slaMultiplier = SLA_TIER_MULTIPLIER[slaTier];
  const safeSurge = Number.isFinite(surgeMultiplier) && surgeMultiplier > 0 ? surgeMultiplier : 1.0;

  const totalEstimatedUsd = roundCurrency(baseSubtotalUsd * safeSurge * slaMultiplier);
  const afterSlaSubtotalUsd = roundCurrency(baseSubtotalUsd * slaMultiplier);
  const slaPremiumUsd = roundCurrency(afterSlaSubtotalUsd - baseSubtotalUsd);
  const surgeDeltaUsd = roundCurrency(totalEstimatedUsd - afterSlaSubtotalUsd);

  const split = calculateEscrowSplit(totalEstimatedUsd);
  const safeBudget = Number.isFinite(maxBudgetUsd) ? roundCurrency(Math.max(0, maxBudgetUsd)) : 0;
  const budgetDeltaUsd = roundCurrency(safeBudget - totalEstimatedUsd);

  return {
    agentId: agent.id,
    agentName: agent.name,
    provider: agent.provider,
    baseTaskRateUsd,
    estimatedComputeUsd,
    baseSubtotalUsd,
    slaTier,
    slaTierLabel: SLA_TIER_LABELS[slaTier],
    slaMultiplier,
    slaPremiumUsd,
    surgeMultiplier: safeSurge,
    surgeDeltaUsd,
    totalEstimatedUsd,
    platformFeeUsd: split.platformFeeUsd,
    providerPayoutUsd: split.providerPayoutUsd,
    maxBudgetUsd: safeBudget,
    withinBudget: totalEstimatedUsd <= safeBudget,
    budgetDeltaUsd,
  };
}

/**
 * Ranks available AI agents for a dispatch request using A2A vertical alignment,
 * MCP tool compatibility, compliance clearances, availability, SLA score, and budget.
 */
export function rankAgentCandidates(
  agents: AgentListing[],
  request: DispatchRequestInput,
  mcpServers: McpServer[],
): CandidateQuote[] {
  const surgeMultiplier = calculateSurgeMultiplier(agents, request.vertical);
  const connectedServerIds = new Set(
    mcpServers.filter((s) => s.status !== 'disconnected').map((s) => s.id),
  );
  const tierMultiplier = SLA_TIER_MULTIPLIER[request.slaTier];

  const quotes: CandidateQuote[] = agents.map((agent) => {
    const missingMcpIds = request.requiredMcpServerIds.filter(
      (id) => !agent.supportedMcpServerIds.includes(id) || !connectedServerIds.has(id),
    );
    const missingCompliance = request.requiredCompliance.filter(
      (std) => !agent.compliance.includes(std),
    );

    const quotedTotalUsd = roundCurrency(
      (agent.baseTaskRateUsd + agent.estimatedComputeUsd) * surgeMultiplier * tierMultiplier,
    );

    const verticalMatch = agent.vertical === request.vertical;
    const isAvailable = agent.availability !== 'offline' && agent.activeJobs < agent.maxConcurrency;
    const withinBudget = quotedTotalUsd <= request.maxBudgetUsd;

    let eligible = true;
    let ineligibleReason: string | undefined;

    if (!verticalMatch) {
      eligible = false;
      ineligibleReason = `Specializes in ${agent.vertical}`;
    } else if (agent.availability === 'offline') {
      eligible = false;
      ineligibleReason = 'Agent is currently offline';
    } else if (!isAvailable) {
      eligible = false;
      ineligibleReason = 'At maximum concurrency';
    } else if (missingCompliance.length > 0) {
      eligible = false;
      ineligibleReason = `Missing ${missingCompliance.join(', ')}`;
    } else if (missingMcpIds.length > 0) {
      eligible = false;
      ineligibleReason = 'Missing required MCP tool binding';
    } else if (!withinBudget) {
      eligible = false;
      ineligibleReason = `Exceeds $${request.maxBudgetUsd.toFixed(0)} budget cap`;
    }

    // Scoring: vertical (35) + SLA reliability (25) + latency/headroom (20) + MCP coverage (10) + rating (10)
    const headroomRatio =
      agent.maxConcurrency > 0
        ? Math.max(0, (agent.maxConcurrency - agent.activeJobs) / agent.maxConcurrency)
        : 0;
    const slaComponent = (agent.slaCompliancePct / 100) * 25;
    const ratingComponent = (agent.rating / 5) * 10;
    const latencyComponent = Math.max(0, 1 - agent.avgLatencySec / 120) * 12 + headroomRatio * 8;
    const mcpComponent =
      request.requiredMcpServerIds.length === 0
        ? 10
        : ((request.requiredMcpServerIds.length - missingMcpIds.length) /
            request.requiredMcpServerIds.length) *
          10;

    const rawScore =
      (verticalMatch ? 35 : 8) + slaComponent + ratingComponent + latencyComponent + mcpComponent;
    const matchScore = Math.min(99, Math.max(12, Math.round(rawScore)));

    const estimatedDurationSec = Math.max(
      12,
      Math.round(agent.avgLatencySec * (1 + agent.activeJobs * 0.12) / (tierMultiplier > 1 ? 1.15 : 1)),
    );

    return {
      agent,
      matchScore,
      surgeMultiplier,
      quotedTotalUsd,
      estimatedDurationSec,
      missingMcpIds,
      missingCompliance,
      eligible,
      ineligibleReason,
    };
  });

  return quotes.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return a.quotedTotalUsd - b.quotedTotalUsd;
  });
}

export type TaskAction = 'advance' | 'approve-hitl' | 'reject-hitl' | 'cancel';

export interface TaskTransitionOutput {
  task: DispatchTask;
  newTraces: ProtocolTraceEvent[];
  settlementUpdate?: SettlementRecord;
}

/**
 * Pure A2A Task State Machine transition function.
 * Generates standardized A2A JSON-RPC 2.0 and MCP protocol trace events on every transition.
 */
export function advanceTaskLifecycle(
  task: DispatchTask,
  action: TaskAction,
  nowIso: string,
  primaryMcpSlug = 'mcp-postgres-readonly',
): TaskTransitionOutput {
  const baseEventId = `evt-${task.id.slice(-4)}-${Math.abs(hashString(nowIso + action + task.state)) % 9999}`;
  const traces: ProtocolTraceEvent[] = [];

  if (action === 'cancel') {
    if (task.state === 'completed' || task.state === 'canceled') {
      return { task, newTraces: [] };
    }
    const canceledTask: DispatchTask = {
      ...task,
      state: 'canceled',
      updatedAt: nowIso,
      outputSummary: 'Dispatch canceled by operator. Escrowed funds released back to workspace.',
    };
    traces.push({
      id: `${baseEventId}-cancel`,
      taskId: task.id,
      timestamp: nowIso,
      protocol: 'A2A',
      direction: 'outbound',
      method: 'tasks/cancel',
      source: 'relay-orchestrator',
      target: task.primaryAgentName,
      statusCode: 'ERROR',
      durationMs: 42,
      payload: {
        jsonrpc: '2.0',
        id: baseEventId,
        method: 'tasks/cancel',
        params: { id: task.id, reason: 'operator_canceled' },
      },
    });
    return {
      task: canceledTask,
      newTraces: traces,
      settlementUpdate: {
        id: `stl-${task.id}`,
        taskId: task.id,
        taskTitle: task.title,
        agentName: task.primaryAgentName,
        provider: 'Escrow Refund',
        vertical: task.vertical,
        settledAt: nowIso,
        status: 'refunded',
        grossUsd: task.escrowUsd,
        platformFeeUsd: 0,
        providerPayoutUsd: 0,
        slaVerified: false,
      },
    };
  }

  if (action === 'approve-hitl' && task.state === 'input-required' && task.hitlGate) {
    const completedTask: DispatchTask = {
      ...task,
      state: 'completed',
      progressPct: 100,
      updatedAt: nowIso,
      slaMet: true,
      hitlGate: {
        ...task.hitlGate,
        decision: 'approved',
        decidedAt: nowIso,
      },
      outputSummary: `Operator approved ${task.hitlGate.toolName} on ${task.hitlGate.mcpServerSlug}. Artifact verified against output schema and escrow settled.`,
    };
    traces.push(
      {
        id: `${baseEventId}-mcp-exec`,
        taskId: task.id,
        timestamp: nowIso,
        protocol: 'MCP',
        direction: 'outbound',
        method: 'tools/call',
        source: task.primaryAgentName,
        target: task.hitlGate.mcpServerSlug,
        statusCode: 'OK',
        durationMs: 184,
        payload: {
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            name: task.hitlGate.toolName,
            arguments: task.hitlGate.payload,
            approvalToken: `hitl_${task.hitlGate.id}`,
          },
        },
      },
      {
        id: `${baseEventId}-a2a-done`,
        taskId: task.id,
        timestamp: nowIso,
        protocol: 'A2A',
        direction: 'inbound',
        method: 'TaskStatusUpdateEvent',
        source: task.primaryAgentName,
        target: 'relay-orchestrator',
        statusCode: 'OK',
        durationMs: 36,
        payload: {
          taskId: task.id,
          status: { state: 'completed', timestamp: nowIso },
          final: true,
          escrowReleaseUsd: task.providerPayoutUsd,
        },
      },
    );
    return {
      task: completedTask,
      newTraces: traces,
      settlementUpdate: {
        id: `stl-${task.id}`,
        taskId: task.id,
        taskTitle: task.title,
        agentName: task.primaryAgentName,
        provider: task.primaryAgentName,
        vertical: task.vertical,
        settledAt: nowIso,
        status: 'settled',
        grossUsd: task.escrowUsd,
        platformFeeUsd: task.platformFeeUsd,
        providerPayoutUsd: task.providerPayoutUsd,
        slaVerified: true,
      },
    };
  }

  if (action === 'reject-hitl' && task.state === 'input-required' && task.hitlGate) {
    const failedTask: DispatchTask = {
      ...task,
      state: 'canceled',
      updatedAt: nowIso,
      slaMet: false,
      hitlGate: {
        ...task.hitlGate,
        decision: 'rejected',
        decidedAt: nowIso,
      },
      outputSummary: `Operator rejected proposed action (${task.hitlGate.toolName}). Execution halted safely and escrow refunded.`,
    };
    traces.push({
      id: `${baseEventId}-hitl-rej`,
      taskId: task.id,
      timestamp: nowIso,
      protocol: 'A2A',
      direction: 'outbound',
      method: 'tasks/send',
      source: 'relay-orchestrator',
      target: task.primaryAgentName,
      statusCode: 'ERROR',
      durationMs: 51,
      payload: {
        jsonrpc: '2.0',
        method: 'tasks/send',
        params: {
          id: task.id,
          message: { role: 'user', parts: [{ type: 'text', text: 'HITL_REJECTED: Abort mutating tool call' }] },
        },
      },
    });
    return {
      task: failedTask,
      newTraces: traces,
      settlementUpdate: {
        id: `stl-${task.id}`,
        taskId: task.id,
        taskTitle: task.title,
        agentName: task.primaryAgentName,
        provider: task.primaryAgentName,
        vertical: task.vertical,
        settledAt: nowIso,
        status: 'refunded',
        grossUsd: task.escrowUsd,
        platformFeeUsd: 0,
        providerPayoutUsd: 0,
        slaVerified: false,
      },
    };
  }

  // Standard step forward ('advance')
  const nextStateMap: Partial<Record<A2ATaskState, A2ATaskState>> = {
    submitted: 'matched',
    matched: 'working',
    working: task.hitlGate ? 'input-required' : 'completed',
  };

  const nextState = nextStateMap[task.state];
  if (!nextState) {
    return { task, newTraces: [] };
  }

  if (nextState === 'working') {
    const updated: DispatchTask = {
      ...task,
      state: 'working',
      progressPct: 48,
      updatedAt: nowIso,
    };
    traces.push({
      id: `${baseEventId}-mcp-call`,
      taskId: task.id,
      timestamp: nowIso,
      protocol: 'MCP',
      direction: 'outbound',
      method: 'tools/call',
      source: task.primaryAgentName,
      target: primaryMcpSlug,
      statusCode: 'OK',
      durationMs: 128,
      payload: {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: 'query_scoped_context', arguments: { taskId: task.id, limit: 50 } },
      },
    });
    return { task: updated, newTraces: traces };
  }

  if (nextState === 'input-required') {
    const updated: DispatchTask = {
      ...task,
      state: 'input-required',
      progressPct: 78,
      updatedAt: nowIso,
    };
    traces.push({
      id: `${baseEventId}-hitl-req`,
      taskId: task.id,
      timestamp: nowIso,
      protocol: 'A2A',
      direction: 'inbound',
      method: 'TaskStatusUpdateEvent',
      source: task.primaryAgentName,
      target: 'relay-orchestrator',
      statusCode: 'ACTION_REQUIRED',
      durationMs: 64,
      payload: {
        taskId: task.id,
        status: { state: 'input-required', timestamp: nowIso },
        reason: 'Mutating MCP tool invocation requires operator sign-off',
      },
    });
    return { task: updated, newTraces: traces };
  }

  if (nextState === 'completed') {
    const updated: DispatchTask = {
      ...task,
      state: 'completed',
      progressPct: 100,
      updatedAt: nowIso,
      slaMet: true,
      outputSummary: `Deliverable verified via A2A TaskArtifactUpdateEvent. All schema assertions passed within SLA window.`,
    };
    traces.push({
      id: `${baseEventId}-complete`,
      taskId: task.id,
      timestamp: nowIso,
      protocol: 'A2A',
      direction: 'inbound',
      method: 'TaskArtifactUpdateEvent',
      source: task.primaryAgentName,
      target: 'relay-orchestrator',
      statusCode: 'OK',
      durationMs: 92,
      payload: {
        taskId: task.id,
        artifact: {
          name: 'verified-output.json',
          mimeType: 'application/json',
          slaVerified: true,
        },
        final: true,
      },
    });
    return {
      task: updated,
      newTraces: traces,
      settlementUpdate: {
        id: `stl-${task.id}`,
        taskId: task.id,
        taskTitle: task.title,
        agentName: task.primaryAgentName,
        provider: task.primaryAgentName,
        vertical: task.vertical,
        settledAt: nowIso,
        status: 'settled',
        grossUsd: task.escrowUsd,
        platformFeeUsd: task.platformFeeUsd,
        providerPayoutUsd: task.providerPayoutUsd,
        slaVerified: true,
      },
    };
  }

  return {
    task: { ...task, state: nextState, progressPct: 20, updatedAt: nowIso },
    newTraces: traces,
  };
}

/**
 * Validates dispatch request inputs without silently substituting empty fields.
 */
export function validateDispatchRequest(input: DispatchRequestInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.title.trim() || input.title.trim().length < 4) {
    errors.title = 'Enter a task title of at least 4 characters.';
  }
  if (!input.objective.trim() || input.objective.trim().length < 10) {
    errors.objective = 'Describe the task objective (at least 10 characters).';
  }
  if (!Number.isFinite(input.maxBudgetUsd) || input.maxBudgetUsd < 20) {
    errors.maxBudgetUsd = 'Budget cap must be at least $20.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validates A2A Agent Card registration form inputs.
 */
export function validateAgentRegistration(input: AgentRegistrationInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.name.trim() || input.name.trim().length < 3) {
    errors.name = 'Agent name must be at least 3 characters.';
  }
  if (!input.provider.trim()) {
    errors.provider = 'Provider organization is required.';
  }
  if (!input.endpointUrl.trim() || !/^https:\/\/.+\..+/.test(input.endpointUrl.trim())) {
    errors.endpointUrl = 'Enter a valid HTTPS A2A endpoint URL (e.g., https://agent.example.com).';
  }
  if (!input.skillName.trim()) {
    errors.skillName = 'Primary A2A skill name is required.';
  }
  const rate = Number(input.baseTaskRateUsd);
  if (!Number.isFinite(rate) || rate < 5 || rate > 5000) {
    errors.baseTaskRateUsd = 'Base task rate must be between $5 and $5,000.';
  }
  const concurrency = Number(input.maxConcurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 100) {
    errors.maxConcurrency = 'Max concurrency must be an integer between 1 and 100.';
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Exports settlement records to RFC-4180 CSV string.
 */
export function buildSettlementCsv(records: SettlementRecord[]): string {
  const headers = [
    'Settlement ID',
    'Task ID',
    'Task Title',
    'Agent',
    'Vertical',
    'Status',
    'Gross USD',
    'Platform Fee USD',
    'Provider Payout USD',
    'SLA Verified',
    'Settled At',
  ];
  const escapeCell = (val: string | number | boolean) => {
    const str = String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const rows = records.map((r) =>
    [
      r.id,
      r.taskId,
      r.taskTitle,
      r.agentName,
      r.vertical,
      r.status,
      r.grossUsd.toFixed(2),
      r.platformFeeUsd.toFixed(2),
      r.providerPayoutUsd.toFixed(2),
      r.slaVerified ? 'Yes' : 'No',
      r.settledAt,
    ]
      .map(escapeCell)
      .join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return hash;
}
