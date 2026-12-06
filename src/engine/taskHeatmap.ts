import type {
  AgentListing,
  AgentVertical,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';

export type HeatmapWindow = 'all' | 30 | 7;

export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type DayLabel = (typeof DAY_LABELS)[number];

export interface HeatmapCell {
  dayIndex: number; // 0 = Mon ... 6 = Sun
  dayLabel: DayLabel;
  hour: number; // 0 ... 23 (UTC)
  hourLabel: string; // "00:00" ... "23:00"
  taskCount: number;
  utilizationPct: number; // 0 ... 100 normalized intensity against fleet slot capacity
  escrowVolumeUsd: number;
  topVertical: AgentVertical | null;
  verticalBreakdown: Partial<Record<AgentVertical, number>>;
  sampleTaskIds: string[];
}

export interface HeatmapWindowSpan {
  startHour: number;
  endHour: number; // exclusive mod 24
  label: string; // e.g. "14:00–17:00 UTC"
  taskCount: number;
  sharePct: number;
}

export interface TaskHeatmapResult {
  cells: HeatmapCell[]; // always 168 cells (7 days x 24 hours)
  dailyTotals: Array<{ dayIndex: number; dayLabel: DayLabel; taskCount: number }>;
  hourlyTotals: Array<{ hour: number; hourLabel: string; taskCount: number }>;
  totalTasks: number;
  maxCellCount: number;
  activeSlotsCount: number;
  peakCell: HeatmapCell | null;
  peakHourWindow: HeatmapWindowSpan | null;
  quietestWindow: HeatmapWindowSpan | null;
  fleetConcurrencyCapacity: number;
  onlineAgentCount: number;
  capacityAdvisory: string;
  anchorDateIso: string | null;
}

export interface BuildTaskHeatmapOptions {
  vertical?: AgentVertical | 'all';
  window?: HeatmapWindow;
  referenceDate?: Date;
}

interface NormalizedTaskSample {
  taskId: string;
  timestampMs: number;
  vertical: AgentVertical;
  escrowUsd: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function formatHourLabel(hour: number): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  return `${String(normalized).padStart(2, '0')}:00`;
}

/**
 * Converts JS UTC day (0 = Sun ... 6 = Sat) into Monday-first index (0 = Mon ... 6 = Sun).
 */
export function toMondayFirstDayIndex(utcDay: number): number {
  return (utcDay + 6) % 7;
}

function normalizeSamples(
  tasks: DispatchTask[],
  settlements: SettlementRecord[],
): NormalizedTaskSample[] {
  const byTaskId = new Map<string, NormalizedTaskSample>();

  // First ingest historical settlement records
  for (const record of settlements) {
    const ts = Date.parse(record.settledAt);
    if (!Number.isFinite(ts)) continue;
    byTaskId.set(record.taskId, {
      taskId: record.taskId,
      timestampMs: ts,
      vertical: record.vertical,
      escrowUsd: Number.isFinite(record.grossUsd) ? record.grossUsd : 0,
    });
  }

  // Live dispatch tasks take precedence on timestamp/escrow for active & recent records
  for (const task of tasks) {
    const ts = Date.parse(task.createdAt);
    if (!Number.isFinite(ts)) continue;
    byTaskId.set(task.id, {
      taskId: task.id,
      timestampMs: ts,
      vertical: task.vertical,
      escrowUsd: Number.isFinite(task.escrowUsd) ? task.escrowUsd : 0,
    });
  }

  return Array.from(byTaskId.values());
}

function findRollingThreeHourWindow(
  hourlyTotals: Array<{ hour: number; taskCount: number }>,
  totalTasks: number,
  mode: 'peak' | 'quiet',
): HeatmapWindowSpan | null {
  if (totalTasks === 0) return null;

  let bestStart = 0;
  let bestSum = mode === 'peak' ? -1 : Number.POSITIVE_INFINITY;

  for (let start = 0; start < 24; start += 1) {
    const sum =
      hourlyTotals[start].taskCount +
      hourlyTotals[(start + 1) % 24].taskCount +
      hourlyTotals[(start + 2) % 24].taskCount;

    if (mode === 'peak' ? sum > bestSum : sum < bestSum) {
      bestSum = sum;
      bestStart = start;
    }
  }

  const endHour = (bestStart + 3) % 24;
  return {
    startHour: bestStart,
    endHour,
    label: `${formatHourLabel(bestStart)}–${formatHourLabel(endHour)} UTC`,
    taskCount: bestSum,
    sharePct: Number(((bestSum / totalTasks) * 100).toFixed(1)),
  };
}

export function buildDailyTaskHeatmap(
  tasks: DispatchTask[],
  settlements: SettlementRecord[],
  agents: AgentListing[],
  options: BuildTaskHeatmapOptions = {},
): TaskHeatmapResult {
  const verticalFilter = options.vertical ?? 'all';
  const windowFilter = options.window ?? 'all';

  const allSamples = normalizeSamples(tasks, settlements);

  // Anchor rolling windows cleanly to the latest event timestamp (or explicit referenceDate)
  const latestSampleMs = allSamples.reduce(
    (max, item) => (item.timestampMs > max ? item.timestampMs : max),
    0,
  );
  const anchorMs = options.referenceDate
    ? options.referenceDate.getTime()
    : latestSampleMs > 0
      ? latestSampleMs
      : Date.now();

  const cutoffMs =
    windowFilter === 'all' ? Number.NEGATIVE_INFINITY : anchorMs - windowFilter * MS_PER_DAY;

  const filteredSamples = allSamples.filter((sample) => {
    if (verticalFilter !== 'all' && sample.vertical !== verticalFilter) {
      return false;
    }
    if (sample.timestampMs < cutoffMs) {
      return false;
    }
    return true;
  });

  // Compute available fleet concurrency in the chosen vertical scope
  const scopedAgents = agents.filter(
    (agent) =>
      agent.availability !== 'offline' &&
      (verticalFilter === 'all' || agent.vertical === verticalFilter),
  );
  const fleetConcurrencyCapacity = scopedAgents.reduce(
    (sum, agent) => sum + Math.max(1, agent.maxConcurrency),
    0,
  );
  const onlineAgentCount = scopedAgents.length;

  // Build mutable 7x24 grid
  const grid: Array<{
    dayIndex: number;
    dayLabel: DayLabel;
    hour: number;
    hourLabel: string;
    taskCount: number;
    escrowVolumeUsd: number;
    verticalCounts: Map<AgentVertical, number>;
    sampleTaskIds: string[];
  }> = [];

  for (let d = 0; d < 7; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      grid.push({
        dayIndex: d,
        dayLabel: DAY_LABELS[d],
        hour: h,
        hourLabel: formatHourLabel(h),
        taskCount: 0,
        escrowVolumeUsd: 0,
        verticalCounts: new Map<AgentVertical, number>(),
        sampleTaskIds: [],
      });
    }
  }

  for (const sample of filteredSamples) {
    const dt = new Date(sample.timestampMs);
    const dayIndex = toMondayFirstDayIndex(dt.getUTCDay());
    const hour = dt.getUTCHours();
    const bucket = grid[dayIndex * 24 + hour];
    bucket.taskCount += 1;
    bucket.escrowVolumeUsd = Number((bucket.escrowVolumeUsd + sample.escrowUsd).toFixed(2));
    bucket.verticalCounts.set(
      sample.vertical,
      (bucket.verticalCounts.get(sample.vertical) ?? 0) + 1,
    );
    if (bucket.sampleTaskIds.length < 3) {
      bucket.sampleTaskIds.push(sample.taskId);
    }
  }

  let maxCellCount = 0;
  for (const bucket of grid) {
    if (bucket.taskCount > maxCellCount) {
      maxCellCount = bucket.taskCount;
    }
  }

  // Utilization scales relative to the observed peak slot (or concurrency benchmark)
  // so enterprise teams can spot relative surge hotspots immediately.
  const utilizationDenominator = Math.max(1, maxCellCount);

  const cells: HeatmapCell[] = grid.map((bucket) => {
    let topVertical: AgentVertical | null = null;
    let topCount = 0;
    const verticalBreakdown: Partial<Record<AgentVertical, number>> = {};

    for (const [vert, count] of bucket.verticalCounts.entries()) {
      verticalBreakdown[vert] = count;
      if (count > topCount) {
        topCount = count;
        topVertical = vert;
      }
    }

    const utilizationPct =
      bucket.taskCount === 0
        ? 0
        : Math.min(100, Math.round((bucket.taskCount / utilizationDenominator) * 100));

    return {
      dayIndex: bucket.dayIndex,
      dayLabel: bucket.dayLabel,
      hour: bucket.hour,
      hourLabel: bucket.hourLabel,
      taskCount: bucket.taskCount,
      utilizationPct,
      escrowVolumeUsd: bucket.escrowVolumeUsd,
      topVertical,
      verticalBreakdown,
      sampleTaskIds: bucket.sampleTaskIds,
    };
  });

  const dailyTotals = DAY_LABELS.map((dayLabel, dayIndex) => {
    let taskCount = 0;
    for (let h = 0; h < 24; h += 1) {
      taskCount += cells[dayIndex * 24 + h].taskCount;
    }
    return { dayIndex, dayLabel, taskCount };
  });

  const hourlyTotals = Array.from({ length: 24 }, (_, hour) => {
    let taskCount = 0;
    for (let d = 0; d < 7; d += 1) {
      taskCount += cells[d * 24 + hour].taskCount;
    }
    return { hour, hourLabel: formatHourLabel(hour), taskCount };
  });

  const totalTasks = filteredSamples.length;
  const activeSlotsCount = cells.filter((c) => c.taskCount > 0).length;

  let peakCell: HeatmapCell | null = null;
  for (const cell of cells) {
    if (cell.taskCount > 0 && (!peakCell || cell.taskCount > peakCell.taskCount)) {
      peakCell = cell;
    }
  }

  const peakHourWindow = findRollingThreeHourWindow(hourlyTotals, totalTasks, 'peak');
  const quietestWindow = findRollingThreeHourWindow(hourlyTotals, totalTasks, 'quiet');

  let capacityAdvisory =
    'No dispatches recorded in this scope. Widen the time window or select All Verticals.';
  if (totalTasks > 0 && peakHourWindow && peakCell) {
    const scopeLabel = verticalFilter === 'all' ? 'fleet' : verticalFilter;
    if (peakHourWindow.sharePct >= 30) {
      const recommendedWorkers = Math.max(1, Math.ceil(peakCell.taskCount / 2));
      capacityAdvisory = `High concentration (${peakHourWindow.sharePct}% of dispatches) during ${peakHourWindow.label}. Pre-warm +${recommendedWorkers} ${scopeLabel} worker${recommendedWorkers === 1 ? '' : 's'} ahead of ${peakCell.dayLabel} ${peakCell.hourLabel} UTC.`;
    } else {
      capacityAdvisory = `Workload is well balanced across ${activeSlotsCount} active slots (${peakHourWindow.sharePct}% during ${peakHourWindow.label}). Schedule MCP maintenance during ${quietestWindow?.label ?? 'off-peak hours'}.`;
    }
  }

  return {
    cells,
    dailyTotals,
    hourlyTotals,
    totalTasks,
    maxCellCount,
    activeSlotsCount,
    peakCell,
    peakHourWindow,
    quietestWindow,
    fleetConcurrencyCapacity,
    onlineAgentCount,
    capacityAdvisory,
    anchorDateIso: latestSampleMs > 0 ? new Date(anchorMs).toISOString() : null,
  };
}
