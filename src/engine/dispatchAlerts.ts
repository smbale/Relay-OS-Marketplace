import type { AgentListing, DispatchTask, ProtocolTraceEvent } from '../types/marketplace';

export interface AlertThresholdConfig {
  maxLatencyMs: number;
  minSlaCompliancePct: number;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholdConfig = {
  maxLatencyMs: 500,
  minSlaCompliancePct: 95,
};

export interface TaskThresholdAlert {
  taskId: string;
  triggered: boolean;
  severity: 'orange' | 'normal';
  responseLatencyMs: number;
  slaCompliancePct: number;
  latencyBreached: boolean;
  slaBreached: boolean;
  reasons: string[];
  badgeLabel: string;
}

export interface DispatchAlertSummary {
  alertsByTaskId: Record<string, TaskThresholdAlert>;
  totalAlertCount: number;
  latencyBreachCount: number;
  slaBreachCount: number;
}

/**
 * Resolves peak agent response latency (ms) for a task from explicit task telemetry
 * or matching protocol wire traces.
 */
export function resolveTaskResponseLatencyMs(
  task: DispatchTask,
  taskTraces: ProtocolTraceEvent[],
): number {
  const maxTraceMs = taskTraces.reduce(
    (max, trace) => (Number.isFinite(trace.durationMs) ? Math.max(max, trace.durationMs) : max),
    0,
  );
  if (typeof task.responseLatencyMs === 'number' && Number.isFinite(task.responseLatencyMs)) {
    return Math.max(Math.round(task.responseLatencyMs), Math.round(maxTraceMs));
  }
  return Math.round(maxTraceMs);
}

/**
 * Resolves effective SLA compliance percentage for a task from explicit task telemetry,
 * assigned primary agent SLA compliance, or task SLA boolean fallback.
 */
export function resolveTaskSlaCompliancePct(
  task: DispatchTask,
  primaryAgent?: AgentListing,
): number {
  if (typeof task.slaCompliancePct === 'number' && Number.isFinite(task.slaCompliancePct)) {
    return Math.round(task.slaCompliancePct * 10) / 10;
  }
  if (primaryAgent && Number.isFinite(primaryAgent.slaCompliancePct)) {
    return Math.round(primaryAgent.slaCompliancePct * 10) / 10;
  }
  return task.slaMet ? 100 : 0;
}

/**
 * Evaluates a single dispatch task against latency and SLA compliance thresholds.
 * Triggers an 'orange' alert when responseLatencyMs > maxLatencyMs (default 500ms)
 * OR slaCompliancePct < minSlaCompliancePct (default 95%).
 */
export function evaluateTaskThresholdAlert(
  task: DispatchTask,
  primaryAgent: AgentListing | undefined,
  taskTraces: ProtocolTraceEvent[],
  thresholds: AlertThresholdConfig = DEFAULT_ALERT_THRESHOLDS,
): TaskThresholdAlert {
  const responseLatencyMs = resolveTaskResponseLatencyMs(task, taskTraces);
  const slaCompliancePct = resolveTaskSlaCompliancePct(task, primaryAgent);

  const latencyBreached = responseLatencyMs > thresholds.maxLatencyMs;
  const slaBreached = slaCompliancePct < thresholds.minSlaCompliancePct;
  const triggered = latencyBreached || slaBreached;

  const reasons: string[] = [];
  if (latencyBreached) {
    reasons.push(
      `Agent response latency ${responseLatencyMs}ms exceeds ${thresholds.maxLatencyMs}ms threshold`,
    );
  }
  if (slaBreached) {
    reasons.push(
      `SLA compliance ${slaCompliancePct.toFixed(1)}% is below ${thresholds.minSlaCompliancePct}% threshold`,
    );
  }

  let badgeLabel = 'Nominal';
  if (latencyBreached && slaBreached) {
    badgeLabel = `Latency ${responseLatencyMs}ms · SLA ${slaCompliancePct.toFixed(1)}%`;
  } else if (latencyBreached) {
    badgeLabel = `High Latency · ${responseLatencyMs}ms`;
  } else if (slaBreached) {
    badgeLabel = `SLA Risk · ${slaCompliancePct.toFixed(1)}%`;
  }

  return {
    taskId: task.id,
    triggered,
    severity: triggered ? 'orange' : 'normal',
    responseLatencyMs,
    slaCompliancePct,
    latencyBreached,
    slaBreached,
    reasons,
    badgeLabel,
  };
}

/**
 * Evaluates threshold alerts across the entire dispatch queue.
 */
export function summarizeDispatchAlerts(
  tasks: DispatchTask[],
  agents: AgentListing[],
  traces: ProtocolTraceEvent[],
  thresholds: AlertThresholdConfig = DEFAULT_ALERT_THRESHOLDS,
): DispatchAlertSummary {
  const agentsById = new Map(agents.map((a) => [a.id, a]));
  const tracesByTaskId = new Map<string, ProtocolTraceEvent[]>();

  for (const trace of traces) {
    const bucket = tracesByTaskId.get(trace.taskId);
    if (bucket) {
      bucket.push(trace);
    } else {
      tracesByTaskId.set(trace.taskId, [trace]);
    }
  }

  const alertsByTaskId: Record<string, TaskThresholdAlert> = {};
  let totalAlertCount = 0;
  let latencyBreachCount = 0;
  let slaBreachCount = 0;

  for (const task of tasks) {
    const alert = evaluateTaskThresholdAlert(
      task,
      agentsById.get(task.primaryAgentId),
      tracesByTaskId.get(task.id) ?? [],
      thresholds,
    );
    alertsByTaskId[task.id] = alert;
    if (alert.triggered) totalAlertCount += 1;
    if (alert.latencyBreached) latencyBreachCount += 1;
    if (alert.slaBreached) slaBreachCount += 1;
  }

  return {
    alertsByTaskId,
    totalAlertCount,
    latencyBreachCount,
    slaBreachCount,
  };
}
