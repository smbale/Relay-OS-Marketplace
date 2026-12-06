import type {
  AgentAvailability,
  AgentListing,
  AgentVertical,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';

export type ForecastRiskLevel = 'nominal' | 'elevated' | 'shortfall';

export interface ResourceForecastDay {
  dayIndex: number;
  dateKey: string;
  label: string;
  dayOfWeek: string;
  availableCapacitySlots: number;
  predictedDemandSlots: number;
  pendingBacklogSlots: number;
  utilizationPct: number;
  shortfallSlots: number;
  predictedComputeUsd: number;
  capacityComputeBudgetUsd: number;
  recommendedSpinUps: number;
  riskLevel: ForecastRiskLevel;
}

export interface ConstrainedAgentForecast {
  agentId: string;
  agentName: string;
  provider: string;
  vertical: AgentVertical;
  availability: AgentAvailability;
  activeJobs: number;
  maxConcurrency: number;
  currentLoadPct: number;
  pendingAssignedTasks: number;
  estimatedComputeUsd: number;
  recommendedAdditionalInstances: number;
  statusLabel: 'Capacity Shortfall' | 'Near Capacity' | 'Offline Standby' | 'Headroom Ready';
}

export interface ResourceForecastSummary {
  days: ResourceForecastDay[];
  availableVerticals: AgentVertical[];
  currentOnlineCapacitySlots: number;
  totalFleetCapacitySlots: number;
  pendingTaskCount: number;
  peakUtilizationPct: number;
  peakDayLabel: string;
  peakDemandSlots: number;
  totalPredictedComputeUsd: number;
  shortfallDayCount: number;
  maxRecommendedSpinUps: number;
  constrainedAgents: ConstrainedAgentForecast[];
  scaleTriggerSlots: number;
}

export interface ResourceForecastOptions {
  vertical?: 'all' | AgentVertical;
  referenceDate?: Date;
  horizonDays?: number;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = [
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

// Realistic enterprise weekday utilization curve (Tue-Thu peak, Sat-Sun trough)
const BASE_WEEKDAY_MULTIPLIER = [0.64, 1.06, 1.18, 1.24, 1.15, 0.98, 0.7] as const;
const BACKLOG_DECAY = [1.0, 0.78, 0.56, 0.36, 0.22, 0.14, 0.08] as const;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function resolveReferenceDate(
  tasks: DispatchTask[],
  settlements: SettlementRecord[],
  explicitDate?: Date,
): Date {
  if (explicitDate && !Number.isNaN(explicitDate.getTime())) {
    return new Date(
      Date.UTC(
        explicitDate.getUTCFullYear(),
        explicitDate.getUTCMonth(),
        explicitDate.getUTCDate(),
      ),
    );
  }

  let maxTs = 0;
  for (const task of tasks) {
    const ts = Date.parse(task.updatedAt || task.createdAt);
    if (Number.isFinite(ts) && ts > maxTs) maxTs = ts;
  }
  for (const record of settlements) {
    const ts = Date.parse(record.settledAt);
    if (Number.isFinite(ts) && ts > maxTs) maxTs = ts;
  }

  const anchor = maxTs > 0 ? new Date(maxTs) : new Date();
  return new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate()),
  );
}

function isPendingOrActiveTask(task: DispatchTask): boolean {
  return (
    task.state === 'submitted' ||
    task.state === 'matched' ||
    task.state === 'working' ||
    task.state === 'input-required'
  );
}

export function buildResourceForecast(
  agents: AgentListing[],
  tasks: DispatchTask[],
  settlements: SettlementRecord[],
  options: ResourceForecastOptions = {},
): ResourceForecastSummary {
  const vertical = options.vertical ?? 'all';
  const horizonDays = Math.max(1, Math.min(14, options.horizonDays ?? 7));

  const availableVerticals = Array.from(
    new Set(agents.map((agent) => agent.vertical)),
  ).sort() as AgentVertical[];

  const scopedAgents =
    vertical === 'all'
      ? agents
      : agents.filter((agent) => agent.vertical === vertical);

  const scopedTasks =
    vertical === 'all'
      ? tasks
      : tasks.filter((task) => task.vertical === vertical);

  const scopedSettlements =
    vertical === 'all'
      ? settlements.filter((s) => s.status !== 'refunded')
      : settlements.filter(
          (s) => s.status !== 'refunded' && s.vertical === vertical,
        );

  const referenceDate = resolveReferenceDate(tasks, settlements, options.referenceDate);

  const onlineAgents = scopedAgents.filter((agent) => agent.availability !== 'offline');
  const currentOnlineCapacitySlots = onlineAgents.reduce(
    (sum, agent) => sum + agent.maxConcurrency,
    0,
  );
  const totalFleetCapacitySlots = scopedAgents.reduce(
    (sum, agent) => sum + agent.maxConcurrency,
    0,
  );

  const pendingTasks = scopedTasks.filter(isPendingOrActiveTask);
  const pendingTaskCount = pendingTasks.length;

  const totalActiveJobs = scopedAgents.reduce((sum, agent) => sum + agent.activeJobs, 0);

  const avgComputePerTaskUsd =
    scopedAgents.length > 0
      ? scopedAgents.reduce((sum, agent) => sum + agent.estimatedComputeUsd, 0) /
        scopedAgents.length
      : 12;

  // Analyze historical weekday distribution from settlements
  const dowCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const record of scopedSettlements) {
    const ts = Date.parse(record.settledAt);
    if (!Number.isFinite(ts)) continue;
    const dow = new Date(ts).getUTCDay();
    dowCounts[dow] += 1;
  }
  const avgDowCount =
    scopedSettlements.length > 0 ? scopedSettlements.length / 7 : 0;

  // Estimate recent 30-day trend intensity relative to baseline
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const recentSettlementsCount = scopedSettlements.filter((record) => {
    const ts = Date.parse(record.settledAt);
    return (
      Number.isFinite(ts) &&
      ts >= referenceDate.getTime() - thirtyDaysMs &&
      ts <= referenceDate.getTime() + 86_400_000
    );
  }).length;

  // Baseline steady-state slot demand anchored strictly to real demand drivers
  // (live active jobs + recent 30-day settlement velocity), independent of fleet capacity
  const historicalBaselineSlots =
    recentSettlementsCount > 0 ? Math.max(2, recentSettlementsCount * 0.68) : 0;

  const steadyStateSlotDemand =
    scopedAgents.length > 0
      ? Math.max(totalActiveJobs * 1.48, historicalBaselineSlots, scopedAgents.length * 1.8)
      : 0;

  // Pending task backlog weight (each pending task adds parallel execution + delegation pressure)
  const backlogPressureBase =
    pendingTasks.reduce((sum, task) => {
      const delegationWeight = 1 + (task.delegatedAgentIds?.length ?? 0) * 0.5;
      const tierWeight =
        task.slaTier === 'mission-critical'
          ? 1.5
          : task.slaTier === 'priority'
            ? 1.2
            : 1.0;
      return sum + delegationWeight * tierWeight;
    }, 0) * 1.35;

  const scaleTriggerSlots = round1(currentOnlineCapacitySlots * 0.85);

  const days: ResourceForecastDay[] = [];
  for (let i = 0; i < horizonDays; i++) {
    const dayOffset = i + 1;
    const dayDate = new Date(referenceDate.getTime() + dayOffset * 86_400_000);
    const dow = dayDate.getUTCDay();
    const dateKey = dayDate.toISOString().slice(0, 10);
    const dayOfWeek = WEEKDAY_NAMES[dow];
    const label = `${dayOfWeek} ${MONTH_NAMES[dayDate.getUTCMonth()]} ${dayDate.getUTCDate()}`;

    const observedDowFactor =
      avgDowCount > 0
        ? Math.max(0.75, Math.min(1.28, dowCounts[dow] / avgDowCount))
        : 1.0;

    // Blend enterprise weekday seasonality with historical settlement weekday pattern
    const combinedWeekdayMultiplier =
      BASE_WEEKDAY_MULTIPLIER[dow] * 0.72 + observedDowFactor * 0.28;

    const trendGrowth = 1 + dayOffset * 0.022;
    const decay = BACKLOG_DECAY[Math.min(i, BACKLOG_DECAY.length - 1)];
    const pendingBacklogSlots = round1(backlogPressureBase * decay);

    const predictedDemandSlots =
      scopedAgents.length === 0
        ? 0
        : round1(
            steadyStateSlotDemand * combinedWeekdayMultiplier * trendGrowth +
              pendingBacklogSlots,
          );

    const availableCapacitySlots = currentOnlineCapacitySlots;
    const utilizationPct =
      availableCapacitySlots > 0
        ? round1((predictedDemandSlots / availableCapacitySlots) * 100)
        : predictedDemandSlots > 0
          ? 100
          : 0;

    const shortfallSlots = round1(
      Math.max(0, predictedDemandSlots - availableCapacitySlots),
    );

    // Recommend spinning up enough instances to keep peak utilization at or below 85%
    const targetRequiredCapacity = Math.ceil(predictedDemandSlots / 0.85);
    const recommendedSpinUps = Math.max(
      0,
      targetRequiredCapacity - availableCapacitySlots,
    );

    const riskLevel: ForecastRiskLevel =
      utilizationPct > 100
        ? 'shortfall'
        : utilizationPct >= 85
          ? 'elevated'
          : 'nominal';

    // Convert predicted slot demand to daily compute USD estimate (avg ~2.2 task waves per slot/day)
    const predictedComputeUsd = round2(
      predictedDemandSlots * avgComputePerTaskUsd * 2.2,
    );
    const capacityComputeBudgetUsd = round2(
      availableCapacitySlots * avgComputePerTaskUsd * 2.2,
    );

    days.push({
      dayIndex: dayOffset,
      dateKey,
      label,
      dayOfWeek,
      availableCapacitySlots,
      predictedDemandSlots,
      pendingBacklogSlots,
      utilizationPct,
      shortfallSlots,
      predictedComputeUsd,
      capacityComputeBudgetUsd,
      recommendedSpinUps,
      riskLevel,
    });
  }

  let peakDay = days[0] ?? null;
  for (const day of days) {
    if (!peakDay || day.utilizationPct > peakDay.utilizationPct) {
      peakDay = day;
    }
  }

  const peakUtilizationPct = peakDay ? peakDay.utilizationPct : 0;
  const peakDayLabel = peakDay ? peakDay.label : 'N/A';
  const peakDemandSlots = peakDay ? peakDay.predictedDemandSlots : 0;
  const totalPredictedComputeUsd = round2(
    days.reduce((sum, day) => sum + day.predictedComputeUsd, 0),
  );
  const shortfallDayCount = days.filter((day) => day.riskLevel === 'shortfall').length;
  const maxRecommendedSpinUps = days.reduce(
    (max, day) => Math.max(max, day.recommendedSpinUps),
    0,
  );

  // Build ranked list of constrained agents for preemptive instance spin-up
  const constrainedAgents: ConstrainedAgentForecast[] = scopedAgents
    .map((agent) => {
      const pendingAssignedTasks = pendingTasks.filter(
        (task) =>
          task.primaryAgentId === agent.id ||
          task.delegatedAgentIds.includes(agent.id),
      ).length;

      const effectiveCapacity =
        agent.availability === 'offline' ? 0 : agent.maxConcurrency;
      const currentLoadPct =
        effectiveCapacity > 0
          ? round1((agent.activeJobs / effectiveCapacity) * 100)
          : 100;

      const projectedPeakJobs =
        agent.activeJobs +
        pendingAssignedTasks +
        Math.ceil(agent.maxConcurrency * (peakUtilizationPct / 100 - 0.72));

      const recommendedAdditionalInstances =
        agent.availability === 'offline'
          ? 1
          : Math.max(
              0,
              Math.ceil(projectedPeakJobs - agent.maxConcurrency * 0.85),
            );

      const statusLabel: ConstrainedAgentForecast['statusLabel'] =
        agent.availability === 'offline'
          ? 'Offline Standby'
          : currentLoadPct >= 85 || recommendedAdditionalInstances >= 2
            ? 'Capacity Shortfall'
            : currentLoadPct >= 65 || recommendedAdditionalInstances === 1
              ? 'Near Capacity'
              : 'Headroom Ready';

      return {
        agentId: agent.id,
        agentName: agent.name,
        provider: agent.provider,
        vertical: agent.vertical,
        availability: agent.availability,
        activeJobs: agent.activeJobs,
        maxConcurrency: agent.maxConcurrency,
        currentLoadPct,
        pendingAssignedTasks,
        estimatedComputeUsd: agent.estimatedComputeUsd,
        recommendedAdditionalInstances,
        statusLabel,
      };
    })
    .sort((a, b) => {
      if (b.recommendedAdditionalInstances !== a.recommendedAdditionalInstances) {
        return b.recommendedAdditionalInstances - a.recommendedAdditionalInstances;
      }
      if (b.currentLoadPct !== a.currentLoadPct) {
        return b.currentLoadPct - a.currentLoadPct;
      }
      return b.pendingAssignedTasks - a.pendingAssignedTasks;
    });

  return {
    days,
    availableVerticals,
    currentOnlineCapacitySlots,
    totalFleetCapacitySlots,
    pendingTaskCount,
    peakUtilizationPct,
    peakDayLabel,
    peakDemandSlots,
    totalPredictedComputeUsd,
    shortfallDayCount,
    maxRecommendedSpinUps,
    constrainedAgents,
    scaleTriggerSlots,
  };
}
