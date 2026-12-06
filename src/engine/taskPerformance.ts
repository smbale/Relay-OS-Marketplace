import type {
  AgentListing,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_FALLBACK_DURATION_SEC = 30;

export interface TaskPerformanceOptions {
  windowDays?: number;
  referenceDate?: Date;
}

export interface TaskPerformanceMetrics {
  windowDays: number;
  anchorDateIso: string | null;
  avgCompletionTimeSec: number | null;
  avgCompletionTimeFormatted: string;
  successRatePct: number | null;
  slaVerifiedRatePct: number | null;
  succeededCount: number;
  failedOrRefundedCount: number;
  finalizedCount: number;
  inProgressCount: number;
  prevAvgCompletionTimeSec: number | null;
  prevSuccessRatePct: number | null;
  completionTimeDeltaSec: number | null;
  successRateDeltaPct: number | null;
}

type NormalizedOutcome = 'succeeded' | 'failed' | 'in-progress';

interface NormalizedDispatchRecord {
  taskId: string;
  timestampMs: number;
  outcome: NormalizedOutcome;
  completionDurationSec: number | null;
  slaVerified: boolean;
}

/**
 * Formats a completion duration in seconds into a concise human-readable label.
 * Examples: 42 -> "42s", 134 -> "2m 14s", 3720 -> "1h 02m", null -> "—".
 */
export function formatCompletionDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const rounded = Math.round(seconds);
  if (rounded < 60) {
    return `${rounded}s`;
  }
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function summarizeWindow(records: NormalizedDispatchRecord[]): {
  avgCompletionTimeSec: number | null;
  successRatePct: number | null;
  slaVerifiedRatePct: number | null;
  succeededCount: number;
  failedOrRefundedCount: number;
  finalizedCount: number;
  inProgressCount: number;
} {
  let succeededCount = 0;
  let failedOrRefundedCount = 0;
  let inProgressCount = 0;
  let slaVerifiedCount = 0;
  let totalDurationSec = 0;
  let durationSamples = 0;

  for (const record of records) {
    if (record.outcome === 'succeeded') {
      succeededCount += 1;
      if (record.slaVerified) {
        slaVerifiedCount += 1;
      }
      if (
        record.completionDurationSec !== null &&
        Number.isFinite(record.completionDurationSec) &&
        record.completionDurationSec > 0
      ) {
        totalDurationSec += record.completionDurationSec;
        durationSamples += 1;
      }
    } else if (record.outcome === 'failed') {
      failedOrRefundedCount += 1;
    } else {
      inProgressCount += 1;
    }
  }

  const finalizedCount = succeededCount + failedOrRefundedCount;
  const avgCompletionTimeSec =
    durationSamples > 0 ? Number((totalDurationSec / durationSamples).toFixed(1)) : null;
  const successRatePct =
    finalizedCount > 0 ? Number(((succeededCount / finalizedCount) * 100).toFixed(1)) : null;
  const slaVerifiedRatePct =
    succeededCount > 0 ? Number(((slaVerifiedCount / succeededCount) * 100).toFixed(1)) : null;

  return {
    avgCompletionTimeSec,
    successRatePct,
    slaVerifiedRatePct,
    succeededCount,
    failedOrRefundedCount,
    finalizedCount,
    inProgressCount,
  };
}

/**
 * Computes rolling 30-day average completion time and success rate across live
 * dispatch tasks and historical settlement records, deduplicated by taskId.
 */
export function computeTaskPerformance(
  tasks: DispatchTask[],
  settlements: SettlementRecord[] = [],
  agents: AgentListing[] = [],
  options: TaskPerformanceOptions = {},
): TaskPerformanceMetrics {
  const windowDays = Math.max(1, Math.floor(options.windowDays ?? 30));

  const agentLatencyById = new Map<string, number>();
  const agentLatencyByName = new Map<string, number>();
  for (const agent of agents) {
    if (Number.isFinite(agent.avgLatencySec) && agent.avgLatencySec > 0) {
      agentLatencyById.set(agent.id, agent.avgLatencySec);
      agentLatencyByName.set(agent.name.toLowerCase(), agent.avgLatencySec);
    }
  }

  const byTaskId = new Map<string, NormalizedDispatchRecord>();

  // 1. Ingest historical settlement records
  for (const record of settlements) {
    const ts = Date.parse(record.settledAt);
    if (!Number.isFinite(ts)) continue;

    const outcome: NormalizedOutcome =
      record.status === 'settled'
        ? 'succeeded'
        : record.status === 'refunded'
          ? 'failed'
          : 'in-progress';

    const agentDuration =
      agentLatencyByName.get(record.agentName.toLowerCase()) ?? DEFAULT_FALLBACK_DURATION_SEC;

    byTaskId.set(record.taskId, {
      taskId: record.taskId,
      timestampMs: ts,
      outcome,
      completionDurationSec: outcome === 'succeeded' ? agentDuration : null,
      slaVerified: Boolean(record.slaVerified),
    });
  }

  // 2. Live dispatch tasks take precedence so real-time completions/cancellations reflect immediately
  for (const task of tasks) {
    const createdMs = Date.parse(task.createdAt);
    const updatedMs = Date.parse(task.updatedAt);
    const timestampMs = Number.isFinite(updatedMs)
      ? updatedMs
      : Number.isFinite(createdMs)
        ? createdMs
        : Number.NaN;

    if (!Number.isFinite(timestampMs)) continue;

    let outcome: NormalizedOutcome;
    if (task.state === 'completed') {
      outcome = 'succeeded';
    } else if (task.state === 'failed' || task.state === 'canceled') {
      outcome = 'failed';
    } else {
      outcome = 'in-progress';
    }

    let completionDurationSec: number | null = null;
    if (outcome === 'succeeded') {
      const elapsedSec =
        Number.isFinite(createdMs) && Number.isFinite(updatedMs)
          ? (updatedMs - createdMs) / 1000
          : 0;
      if (elapsedSec >= 1) {
        completionDurationSec = Number(elapsedSec.toFixed(1));
      } else {
        completionDurationSec =
          agentLatencyById.get(task.primaryAgentId) ??
          agentLatencyByName.get(task.primaryAgentName.toLowerCase()) ??
          DEFAULT_FALLBACK_DURATION_SEC;
      }
    }

    byTaskId.set(task.id, {
      taskId: task.id,
      timestampMs,
      outcome,
      completionDurationSec,
      slaVerified: Boolean(task.slaMet),
    });
  }

  const allRecords = Array.from(byTaskId.values());

  if (allRecords.length === 0) {
    return {
      windowDays,
      anchorDateIso: options.referenceDate ? options.referenceDate.toISOString() : null,
      avgCompletionTimeSec: null,
      avgCompletionTimeFormatted: '—',
      successRatePct: null,
      slaVerifiedRatePct: null,
      succeededCount: 0,
      failedOrRefundedCount: 0,
      finalizedCount: 0,
      inProgressCount: 0,
      prevAvgCompletionTimeSec: null,
      prevSuccessRatePct: null,
      completionTimeDeltaSec: null,
      successRateDeltaPct: null,
    };
  }

  const maxRecordMs = allRecords.reduce(
    (max, item) => (item.timestampMs > max ? item.timestampMs : max),
    Number.NEGATIVE_INFINITY,
  );
  const anchorMs = options.referenceDate ? options.referenceDate.getTime() : maxRecordMs;
  const windowMs = windowDays * MS_PER_DAY;
  const currentCutoffMs = anchorMs - windowMs;
  const prevCutoffMs = anchorMs - 2 * windowMs;

  const currentWindowRecords = allRecords.filter(
    (record) => record.timestampMs >= currentCutoffMs && record.timestampMs <= anchorMs,
  );
  const prevWindowRecords = allRecords.filter(
    (record) => record.timestampMs >= prevCutoffMs && record.timestampMs < currentCutoffMs,
  );

  const current = summarizeWindow(currentWindowRecords);
  const prev = summarizeWindow(prevWindowRecords);

  const completionTimeDeltaSec =
    current.avgCompletionTimeSec !== null && prev.avgCompletionTimeSec !== null
      ? Number((current.avgCompletionTimeSec - prev.avgCompletionTimeSec).toFixed(1))
      : null;

  const successRateDeltaPct =
    current.successRatePct !== null && prev.successRatePct !== null
      ? Number((current.successRatePct - prev.successRatePct).toFixed(1))
      : null;

  return {
    windowDays,
    anchorDateIso: new Date(anchorMs).toISOString(),
    avgCompletionTimeSec: current.avgCompletionTimeSec,
    avgCompletionTimeFormatted: formatCompletionDuration(current.avgCompletionTimeSec),
    successRatePct: current.successRatePct,
    slaVerifiedRatePct: current.slaVerifiedRatePct,
    succeededCount: current.succeededCount,
    failedOrRefundedCount: current.failedOrRefundedCount,
    finalizedCount: current.finalizedCount,
    inProgressCount: current.inProgressCount,
    prevAvgCompletionTimeSec: prev.avgCompletionTimeSec,
    prevSuccessRatePct: prev.successRatePct,
    completionTimeDeltaSec,
    successRateDeltaPct,
  };
}
