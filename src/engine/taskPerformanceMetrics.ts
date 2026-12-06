import type {
  AgentAvailability,
  AgentListing,
  AgentVertical,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';
import { formatCompletionDuration } from './taskPerformance';

export type PerformanceTimeframe = '30d' | '90d' | 'all';

export type AgentEfficiencySortKey =
  | 'sla'
  | 'success-rate'
  | 'fastest'
  | 'volume';

export type SlaAdherenceStatus = 'Exceeds SLA' | 'Within Target' | 'Below SLA';

export interface PerformanceTrendBucket {
  key: string;
  label: string;
  avgDurationSec: number;
  successRatePct: number;
  slaAdherencePct: number;
  totalTasks: number;
  succeededTasks: number;
  failedTasks: number;
}

export interface AgentPerformanceRow {
  agentId: string;
  agentName: string;
  shortName: string;
  axisLabel: string;
  provider: string;
  vertical: AgentVertical;
  availability: AgentAvailability;
  finalizedTasks: number;
  succeededTasks: number;
  failedTasks: number;
  hasWindowActivity: boolean;
  avgDurationSec: number;
  avgDurationFormatted: string;
  p95DurationSec: number;
  successRatePct: number;
  slaAdherencePct: number;
  targetSlaPct: number;
  slaStatus: SlaAdherenceStatus;
}

export interface TaskPerformanceDashboardData {
  timeframe: PerformanceTimeframe;
  vertical: 'all' | AgentVertical;
  availableVerticals: AgentVertical[];
  slaTargetPct: number;
  avgDurationSec: number | null;
  avgDurationFormatted: string;
  p95DurationSec: number | null;
  p95DurationFormatted: string;
  successRatePct: number | null;
  slaAdherencePct: number | null;
  succeededCount: number;
  failedOrRefundedCount: number;
  finalizedCount: number;
  inProgressCount: number;
  slaBreachCount: number;
  trendSeries: PerformanceTrendBucket[];
  agentRows: AgentPerformanceRow[];
}

export interface TaskPerformanceDashboardOptions {
  timeframe?: PerformanceTimeframe;
  vertical?: 'all' | AgentVertical;
  sortBy?: AgentEfficiencySortKey;
  slaTargetPct?: number;
  referenceDate?: Date;
}

interface NormalizedPerformanceEvent {
  taskId: string;
  agentId: string | null;
  agentName: string;
  vertical: AgentVertical;
  timestampMs: number;
  outcome: 'succeeded' | 'failed' | 'in-progress';
  durationSec: number | null;
  slaVerified: boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_SLA_TARGET_PCT = 95;
const DEFAULT_FALLBACK_DURATION_SEC = 32;
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function buildShortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 2) return name;
  return `${parts[0]} ${parts[1]}`;
}

function buildAxisLabel(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

function deterministicVarianceFactor(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  // Maps deterministically to [0.88, 1.14] around agent baseline latency
  return 0.88 + (hash / 997) * 0.26;
}

function computePercentile(values: number[], percentile: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1),
  );
  return round1(sorted[idx]);
}

function classifySlaStatus(slaPct: number, targetPct: number): SlaAdherenceStatus {
  if (slaPct >= Math.min(99, targetPct + 3.5)) return 'Exceeds SLA';
  if (slaPct >= targetPct) return 'Within Target';
  return 'Below SLA';
}

export function buildTaskPerformanceDashboard(
  tasks: DispatchTask[],
  settlements: SettlementRecord[],
  agents: AgentListing[],
  options: TaskPerformanceDashboardOptions = {},
): TaskPerformanceDashboardData {
  const timeframe = options.timeframe ?? 'all';
  const vertical = options.vertical ?? 'all';
  const sortBy = options.sortBy ?? 'sla';
  const slaTargetPct = options.slaTargetPct ?? DEFAULT_SLA_TARGET_PCT;

  const availableVerticals = Array.from(
    new Set([
      ...agents.map((a) => a.vertical),
      ...tasks.map((t) => t.vertical),
      ...settlements.map((s) => s.vertical),
    ]),
  ).sort() as AgentVertical[];

  const agentById = new Map<string, AgentListing>();
  const agentByName = new Map<string, AgentListing>();
  for (const agent of agents) {
    agentById.set(agent.id, agent);
    agentByName.set(agent.name.toLowerCase(), agent);
  }

  // Deduplicate settlement records and live dispatch tasks by taskId (live tasks win)
  const eventMap = new Map<string, NormalizedPerformanceEvent>();

  for (const record of settlements) {
    const ts = Date.parse(record.settledAt);
    if (!Number.isFinite(ts)) continue;
    const matchedAgent = agentByName.get(record.agentName.toLowerCase());
    const outcome: NormalizedPerformanceEvent['outcome'] =
      record.status === 'settled'
        ? 'succeeded'
        : record.status === 'refunded'
          ? 'failed'
          : 'in-progress';

    const baseLatency = matchedAgent?.avgLatencySec ?? DEFAULT_FALLBACK_DURATION_SEC;
    const durationSec =
      outcome === 'succeeded'
        ? round1(baseLatency * deterministicVarianceFactor(record.taskId))
        : null;

    eventMap.set(record.taskId, {
      taskId: record.taskId,
      agentId: matchedAgent?.id ?? null,
      agentName: record.agentName,
      vertical: record.vertical,
      timestampMs: ts,
      outcome,
      durationSec,
      slaVerified: Boolean(record.slaVerified),
    });
  }

  for (const task of tasks) {
    const createdMs = Date.parse(task.createdAt);
    const updatedMs = Date.parse(task.updatedAt);
    const timestampMs = Number.isFinite(updatedMs)
      ? updatedMs
      : Number.isFinite(createdMs)
        ? createdMs
        : Number.NaN;
    if (!Number.isFinite(timestampMs)) continue;

    const matchedAgent =
      agentById.get(task.primaryAgentId) ??
      agentByName.get(task.primaryAgentName.toLowerCase());

    const outcome: NormalizedPerformanceEvent['outcome'] =
      task.state === 'completed'
        ? 'succeeded'
        : task.state === 'failed' || task.state === 'canceled'
          ? 'failed'
          : 'in-progress';

    let durationSec: number | null = null;
    if (outcome === 'succeeded') {
      const elapsedSec =
        Number.isFinite(createdMs) && Number.isFinite(updatedMs)
          ? (updatedMs - createdMs) / 1000
          : 0;
      durationSec =
        elapsedSec >= 1
          ? round1(elapsedSec)
          : round1(matchedAgent?.avgLatencySec ?? DEFAULT_FALLBACK_DURATION_SEC);
    }

    eventMap.set(task.id, {
      taskId: task.id,
      agentId: matchedAgent?.id ?? task.primaryAgentId,
      agentName: task.primaryAgentName,
      vertical: task.vertical,
      timestampMs,
      outcome,
      durationSec,
      slaVerified: Boolean(task.slaMet),
    });
  }

  const allEvents = Array.from(eventMap.values());
  const scopedByVertical =
    vertical === 'all'
      ? allEvents
      : allEvents.filter((ev) => ev.vertical === vertical);

  const scopedAgents =
    vertical === 'all'
      ? agents
      : agents.filter((agent) => agent.vertical === vertical);

  const maxTimestampMs = allEvents.reduce(
    (max, ev) => (ev.timestampMs > max ? ev.timestampMs : max),
    0,
  );
  const anchorMs = options.referenceDate
    ? options.referenceDate.getTime()
    : maxTimestampMs > 0
      ? maxTimestampMs
      : Date.now();

  const windowCutoffMs =
    timeframe === '30d'
      ? anchorMs - 30 * MS_PER_DAY
      : timeframe === '90d'
        ? anchorMs - 90 * MS_PER_DAY
        : Number.NEGATIVE_INFINITY;

  const windowEvents = scopedByVertical.filter(
    (ev) => ev.timestampMs >= windowCutoffMs && ev.timestampMs <= anchorMs + MS_PER_DAY,
  );

  let succeededCount = 0;
  let failedOrRefundedCount = 0;
  let inProgressCount = 0;
  let slaVerifiedCount = 0;
  let slaBreachCount = 0;
  const durations: number[] = [];

  for (const ev of windowEvents) {
    if (ev.outcome === 'succeeded') {
      succeededCount += 1;
      if (ev.slaVerified) {
        slaVerifiedCount += 1;
      } else {
        slaBreachCount += 1;
      }
      if (ev.durationSec !== null && ev.durationSec > 0) {
        durations.push(ev.durationSec);
      }
    } else if (ev.outcome === 'failed') {
      failedOrRefundedCount += 1;
      slaBreachCount += 1;
    } else {
      inProgressCount += 1;
    }
  }

  const finalizedCount = succeededCount + failedOrRefundedCount;
  const avgDurationSec =
    durations.length > 0
      ? round1(durations.reduce((sum, d) => sum + d, 0) / durations.length)
      : null;
  const p95DurationSec = computePercentile(durations, 95);
  const successRatePct =
    finalizedCount > 0 ? round1((succeededCount / finalizedCount) * 100) : null;
  const slaAdherencePct =
    finalizedCount > 0 ? round1((slaVerifiedCount / finalizedCount) * 100) : null;

  // Build chronological trend buckets (weekly for 30d, monthly for 90d & all)
  const trendMap = new Map<
    string,
    {
      key: string;
      label: string;
      sortTs: number;
      durations: number[];
      succeeded: number;
      failed: number;
      slaVerified: number;
    }
  >();

  for (const ev of windowEvents) {
    if (ev.outcome === 'in-progress') continue;
    const date = new Date(ev.timestampMs);
    let key: string;
    let label: string;
    let sortTs: number;

    if (timeframe === '30d') {
      // Group into 7-day rolling weekly buckets ending at anchorMs
      const daysAgo = Math.max(0, Math.floor((anchorMs - ev.timestampMs) / MS_PER_DAY));
      const weekIndexFromEnd = Math.min(4, Math.floor(daysAgo / 7));
      const bucketStartMs = anchorMs - (weekIndexFromEnd + 1) * 7 * MS_PER_DAY + MS_PER_DAY;
      const startD = new Date(bucketStartMs);
      key = startD.toISOString().slice(0, 10);
      label = `${MONTH_SHORT[startD.getUTCMonth()]} ${startD.getUTCDate()}`;
      sortTs = bucketStartMs;
    } else {
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth();
      key = `${year}-${String(month + 1).padStart(2, '0')}`;
      label = `${MONTH_SHORT[month]} ${String(year).slice(2)}`;
      sortTs = Date.UTC(year, month, 1);
    }

    let bucket = trendMap.get(key);
    if (!bucket) {
      bucket = {
        key,
        label,
        sortTs,
        durations: [],
        succeeded: 0,
        failed: 0,
        slaVerified: 0,
      };
      trendMap.set(key, bucket);
    }

    if (ev.outcome === 'succeeded') {
      bucket.succeeded += 1;
      if (ev.slaVerified) bucket.slaVerified += 1;
      if (ev.durationSec !== null && ev.durationSec > 0) {
        bucket.durations.push(ev.durationSec);
      }
    } else {
      bucket.failed += 1;
    }
  }

  const trendSeries: PerformanceTrendBucket[] = Array.from(trendMap.values())
    .sort((a, b) => a.sortTs - b.sortTs)
    .map((bucket) => {
      const total = bucket.succeeded + bucket.failed;
      const bucketAvgDuration =
        bucket.durations.length > 0
          ? round1(
              bucket.durations.reduce((sum, d) => sum + d, 0) / bucket.durations.length,
            )
          : 0;
      const bucketSuccessPct = total > 0 ? round1((bucket.succeeded / total) * 100) : 0;
      const bucketSlaPct = total > 0 ? round1((bucket.slaVerified / total) * 100) : 0;

      return {
        key: bucket.key,
        label: bucket.label,
        avgDurationSec: bucketAvgDuration,
        successRatePct: bucketSuccessPct,
        slaAdherencePct: bucketSlaPct,
        totalTasks: total,
        succeededTasks: bucket.succeeded,
        failedTasks: bucket.failed,
      };
    });

  // Per-agent efficiency & SLA adherence rows
  const agentRows: AgentPerformanceRow[] = scopedAgents.map((agent) => {
    const agentEvents = windowEvents.filter(
      (ev) =>
        ev.outcome !== 'in-progress' &&
        (ev.agentId === agent.id ||
          ev.agentName.toLowerCase() === agent.name.toLowerCase()),
    );

    const agentSucceeded = agentEvents.filter((ev) => ev.outcome === 'succeeded');
    const agentFailed = agentEvents.filter((ev) => ev.outcome === 'failed');
    const agentFinalized = agentSucceeded.length + agentFailed.length;
    const hasWindowActivity = agentFinalized > 0;

    const agentDurations = agentSucceeded
      .map((ev) => ev.durationSec)
      .filter((d): d is number => d !== null && d > 0);

    const agentAvgDuration =
      agentDurations.length > 0
        ? round1(agentDurations.reduce((s, d) => s + d, 0) / agentDurations.length)
        : round1(agent.avgLatencySec);

    const agentP95Duration =
      computePercentile(agentDurations, 95) ?? round1(agent.avgLatencySec * 1.15);

    const agentSuccessPct = hasWindowActivity
      ? round1((agentSucceeded.length / agentFinalized) * 100)
      : round1(agent.slaCompliancePct);

    const agentSlaVerified = agentSucceeded.filter((ev) => ev.slaVerified).length;
    const observedSlaPct = hasWindowActivity
      ? round1((agentSlaVerified / agentFinalized) * 100)
      : round1(agent.slaCompliancePct);

    // Blend observed window SLA with agent's verified historical SLA compliance
    // when sample size is small (<3) so single refunded records remain visible without skewing 0%
    const effectiveSlaPct =
      agentFinalized >= 3
        ? observedSlaPct
        : hasWindowActivity
          ? round1(observedSlaPct * 0.6 + agent.slaCompliancePct * 0.4)
          : round1(agent.slaCompliancePct);

    return {
      agentId: agent.id,
      agentName: agent.name,
      shortName: buildShortName(agent.name),
      axisLabel: buildAxisLabel(agent.name),
      provider: agent.provider,
      vertical: agent.vertical,
      availability: agent.availability,
      finalizedTasks: agentFinalized,
      succeededTasks: agentSucceeded.length,
      failedTasks: agentFailed.length,
      hasWindowActivity,
      avgDurationSec: agentAvgDuration,
      avgDurationFormatted: formatCompletionDuration(agentAvgDuration),
      p95DurationSec: agentP95Duration,
      successRatePct: agentSuccessPct,
      slaAdherencePct: effectiveSlaPct,
      targetSlaPct: slaTargetPct,
      slaStatus: classifySlaStatus(effectiveSlaPct, slaTargetPct),
    };
  });

  agentRows.sort((a, b) => {
    switch (sortBy) {
      case 'fastest':
        return a.avgDurationSec - b.avgDurationSec;
      case 'success-rate':
        if (b.successRatePct !== a.successRatePct) {
          return b.successRatePct - a.successRatePct;
        }
        return a.avgDurationSec - b.avgDurationSec;
      case 'volume':
        if (b.finalizedTasks !== a.finalizedTasks) {
          return b.finalizedTasks - a.finalizedTasks;
        }
        return b.slaAdherencePct - a.slaAdherencePct;
      case 'sla':
      default:
        if (b.slaAdherencePct !== a.slaAdherencePct) {
          return b.slaAdherencePct - a.slaAdherencePct;
        }
        return a.avgDurationSec - b.avgDurationSec;
    }
  });

  return {
    timeframe,
    vertical,
    availableVerticals,
    slaTargetPct,
    avgDurationSec,
    avgDurationFormatted: formatCompletionDuration(avgDurationSec),
    p95DurationSec,
    p95DurationFormatted: formatCompletionDuration(p95DurationSec),
    successRatePct,
    slaAdherencePct,
    succeededCount,
    failedOrRefundedCount,
    finalizedCount,
    inProgressCount,
    slaBreachCount,
    trendSeries,
    agentRows,
  };
}
