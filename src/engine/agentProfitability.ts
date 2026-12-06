import type {
  AgentAvailability,
  AgentListing,
  AgentVertical,
  DispatchTask,
  MicropaymentReceipt,
  SettlementRecord,
} from '../types/marketplace';

export type ProfitabilitySortKey =
  | 'efficiency'
  | 'lowest-cost'
  | 'highest-margin'
  | 'base-rate';

export type ProfitabilityEfficiencyTier =
  | 'High Efficiency'
  | 'Balanced'
  | 'Compute Heavy';

export interface AgentProfitabilityRow {
  agentId: string;
  agentName: string;
  shortName: string;
  axisLabel: string;
  provider: string;
  vertical: AgentVertical;
  availability: AgentAvailability;
  baseRateUsd: number;
  actualComputeCostUsd: number;
  micropaymentOverheadUsd: number;
  platformFeeUsd: number;
  totalUnitCostUsd: number;
  avgGrossTaskUsd: number;
  netPartnerMarginUsd: number;
  netMarginPct: number;
  computeSharePct: number;
  feeSharePct: number;
  costEfficiencyScore: number;
  efficiencyTier: ProfitabilityEfficiencyTier;
  observedSettlementCount: number;
  totalBaseSpendUsd: number;
  totalComputeSpendUsd: number;
  totalPlatformFeeSpendUsd: number;
  totalGrossSpendUsd: number;
  slaCompliancePct: number;
  rating: number;
}

export interface AgentProfitabilitySummary {
  rows: AgentProfitabilityRow[];
  availableVerticals: AgentVertical[];
  mostEfficientAgent: AgentProfitabilityRow | null;
  avgBaseRateUsd: number;
  avgComputeCostUsd: number;
  avgPlatformFeeUsd: number;
  avgComputeSharePct: number;
  totalProcurementSpendUsd: number;
  totalPlatformFeesUsd: number;
  totalComputeSpendUsd: number;
  totalObservedSettlements: number;
}

export interface AgentProfitabilityOptions {
  vertical?: 'all' | AgentVertical;
  sortBy?: ProfitabilitySortKey;
}

const RELAY_PLATFORM_FEE_RATE = 0.12;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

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
  return first.length > 11 ? `${first.slice(0, 10)}…` : first;
}

export function buildAgentProfitabilityAnalysis(
  agents: AgentListing[],
  settlements: SettlementRecord[],
  tasks: DispatchTask[],
  micropayments: MicropaymentReceipt[],
  options: AgentProfitabilityOptions = {},
): AgentProfitabilitySummary {
  const vertical = options.vertical ?? 'all';
  const sortBy = options.sortBy ?? 'efficiency';

  const availableVerticals = Array.from(
    new Set(agents.map((agent) => agent.vertical)),
  ).sort() as AgentVertical[];

  const scopedAgents =
    vertical === 'all'
      ? agents
      : agents.filter((agent) => agent.vertical === vertical);

  if (scopedAgents.length === 0) {
    return {
      rows: [],
      availableVerticals,
      mostEfficientAgent: null,
      avgBaseRateUsd: 0,
      avgComputeCostUsd: 0,
      avgPlatformFeeUsd: 0,
      avgComputeSharePct: 0,
      totalProcurementSpendUsd: 0,
      totalPlatformFeesUsd: 0,
      totalComputeSpendUsd: 0,
      totalObservedSettlements: 0,
    };
  }

  // First pass: calculate raw unit & aggregate financials for each scoped agent
  const rawEntries = scopedAgents.map((agent) => {
    const matchedSettlements = settlements.filter(
      (record) => record.agentName === agent.name && record.status !== 'refunded',
    );
    const matchedTasks = tasks.filter(
      (task) =>
        task.primaryAgentId === agent.id &&
        task.state !== 'canceled' &&
        task.state !== 'failed',
    );
    const matchedMicropayments = micropayments.filter(
      (receipt) => receipt.agentId === agent.id && receipt.status === 'settled',
    );

    const observedSettlementCount = matchedSettlements.length;
    const denominatorTasks = Math.max(observedSettlementCount, matchedTasks.length, 1);

    const totalMicropaymentUsd = matchedMicropayments.reduce(
      (sum, receipt) => sum + receipt.amountUsd,
      0,
    );
    const micropaymentOverheadUsd = round2(totalMicropaymentUsd / denominatorTasks);

    // Base rate from partner listing
    const baseRateUsd = round2(agent.baseTaskRateUsd);

    // Actual compute cost = partner compute baseline + observed MPP/x402 tool overhead
    // Slight deterministic variance based on real task surge if settlements exist
    const avgObservedGross =
      observedSettlementCount > 0
        ? matchedSettlements.reduce((sum, r) => sum + r.grossUsd, 0) /
          observedSettlementCount
        : matchedTasks.length > 0
          ? matchedTasks.reduce((sum, t) => sum + t.escrowUsd, 0) / matchedTasks.length
          : baseRateUsd + agent.estimatedComputeUsd;

    const avgObservedFee =
      observedSettlementCount > 0
        ? matchedSettlements.reduce((sum, r) => sum + r.platformFeeUsd, 0) /
          observedSettlementCount
        : matchedTasks.length > 0
          ? matchedTasks.reduce((sum, t) => sum + t.platformFeeUsd, 0) /
            matchedTasks.length
          : avgObservedGross * RELAY_PLATFORM_FEE_RATE;

    const actualComputeCostUsd = round2(agent.estimatedComputeUsd + micropaymentOverheadUsd);
    const platformFeeUsd = round2(avgObservedFee);
    const totalUnitCostUsd = round2(baseRateUsd + actualComputeCostUsd + platformFeeUsd);
    const avgGrossTaskUsd = round2(avgObservedGross);

    const avgProviderPayoutUsd = round2(Math.max(0, avgGrossTaskUsd - platformFeeUsd));
    const netPartnerMarginUsd = round2(
      Math.max(0, avgProviderPayoutUsd - actualComputeCostUsd),
    );
    const netMarginPct =
      avgGrossTaskUsd > 0 ? round1((netPartnerMarginUsd / avgGrossTaskUsd) * 100) : 0;

    const computeSharePct =
      totalUnitCostUsd > 0 ? round1((actualComputeCostUsd / totalUnitCostUsd) * 100) : 0;
    const feeSharePct =
      totalUnitCostUsd > 0 ? round1((platformFeeUsd / totalUnitCostUsd) * 100) : 0;

    // Aggregate spend across observed settlements (or 1 baseline run if no historical settlements yet)
    const totalBaseSpendUsd = round2(baseRateUsd * observedSettlementCount);
    const totalComputeSpendUsd = round2(
      actualComputeCostUsd * observedSettlementCount +
        (observedSettlementCount === 0 ? totalMicropaymentUsd : 0),
    );
    const totalPlatformFeeSpendUsd = round2(
      matchedSettlements.reduce((sum, r) => sum + r.platformFeeUsd, 0),
    );
    const totalGrossSpendUsd = round2(
      matchedSettlements.reduce((sum, r) => sum + r.grossUsd, 0) + totalMicropaymentUsd,
    );

    return {
      agent,
      baseRateUsd,
      actualComputeCostUsd,
      micropaymentOverheadUsd,
      platformFeeUsd,
      totalUnitCostUsd,
      avgGrossTaskUsd,
      netPartnerMarginUsd,
      netMarginPct,
      computeSharePct,
      feeSharePct,
      observedSettlementCount,
      totalBaseSpendUsd,
      totalComputeSpendUsd,
      totalPlatformFeeSpendUsd,
      totalGrossSpendUsd,
    };
  });

  // Normalize unit cost competitiveness across scoped fleet for efficiency score
  const unitCosts = rawEntries.map((entry) => entry.totalUnitCostUsd);
  const minUnitCost = Math.min(...unitCosts);
  const maxUnitCost = Math.max(...unitCosts);
  const unitCostSpread = maxUnitCost - minUnitCost;

  const rows: AgentProfitabilityRow[] = rawEntries.map((entry) => {
    // 1. Price competitiveness (0..45 pts): lower total unit cost scores higher
    const priceScore =
      unitCostSpread > 0
        ? ((maxUnitCost - entry.totalUnitCostUsd) / unitCostSpread) * 45
        : 35;

    // 2. Compute overhead discipline (0..30 pts): lower compute share % scores higher
    const computeDisciplineScore = Math.max(
      0,
      Math.min(30, ((35 - entry.computeSharePct) / 25) * 30),
    );

    // 3. SLA reliability & quality (0..25 pts)
    const slaFactor = Math.max(0, Math.min(1, (entry.agent.slaCompliancePct - 88) / 12));
    const slaScore = slaFactor * 25;

    const costEfficiencyScore = Math.round(
      Math.max(1, Math.min(99, priceScore + computeDisciplineScore + slaScore)),
    );

    const efficiencyTier: ProfitabilityEfficiencyTier =
      costEfficiencyScore >= 72
        ? 'High Efficiency'
        : costEfficiencyScore >= 52
          ? 'Balanced'
          : 'Compute Heavy';

    return {
      agentId: entry.agent.id,
      agentName: entry.agent.name,
      shortName: buildShortName(entry.agent.name),
      axisLabel: buildAxisLabel(entry.agent.name),
      provider: entry.agent.provider,
      vertical: entry.agent.vertical,
      availability: entry.agent.availability,
      baseRateUsd: entry.baseRateUsd,
      actualComputeCostUsd: entry.actualComputeCostUsd,
      micropaymentOverheadUsd: entry.micropaymentOverheadUsd,
      platformFeeUsd: entry.platformFeeUsd,
      totalUnitCostUsd: entry.totalUnitCostUsd,
      avgGrossTaskUsd: entry.avgGrossTaskUsd,
      netPartnerMarginUsd: entry.netPartnerMarginUsd,
      netMarginPct: entry.netMarginPct,
      computeSharePct: entry.computeSharePct,
      feeSharePct: entry.feeSharePct,
      costEfficiencyScore,
      efficiencyTier,
      observedSettlementCount: entry.observedSettlementCount,
      totalBaseSpendUsd: entry.totalBaseSpendUsd,
      totalComputeSpendUsd: entry.totalComputeSpendUsd,
      totalPlatformFeeSpendUsd: entry.totalPlatformFeeSpendUsd,
      totalGrossSpendUsd: entry.totalGrossSpendUsd,
      slaCompliancePct: entry.agent.slaCompliancePct,
      rating: entry.agent.rating,
    };
  });

  // Identify most efficient agent independent of active sort
  const mostEfficientAgent = [...rows].sort((a, b) => {
    if (b.costEfficiencyScore !== a.costEfficiencyScore) {
      return b.costEfficiencyScore - a.costEfficiencyScore;
    }
    return a.totalUnitCostUsd - b.totalUnitCostUsd;
  })[0] ?? null;

  // Apply requested sort
  const sortedRows = [...rows].sort((a, b) => {
    switch (sortBy) {
      case 'lowest-cost':
        return a.totalUnitCostUsd - b.totalUnitCostUsd;
      case 'highest-margin':
        return b.netMarginPct - a.netMarginPct;
      case 'base-rate':
        return a.baseRateUsd - b.baseRateUsd;
      case 'efficiency':
      default:
        if (b.costEfficiencyScore !== a.costEfficiencyScore) {
          return b.costEfficiencyScore - a.costEfficiencyScore;
        }
        return a.totalUnitCostUsd - b.totalUnitCostUsd;
    }
  });

  const count = sortedRows.length;
  const avgBaseRateUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.baseRateUsd, 0) / count,
  );
  const avgComputeCostUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.actualComputeCostUsd, 0) / count,
  );
  const avgPlatformFeeUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.platformFeeUsd, 0) / count,
  );
  const avgComputeSharePct = round1(
    sortedRows.reduce((sum, row) => sum + row.computeSharePct, 0) / count,
  );
  const totalProcurementSpendUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.totalGrossSpendUsd, 0),
  );
  const totalPlatformFeesUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.totalPlatformFeeSpendUsd, 0),
  );
  const totalComputeSpendUsd = round2(
    sortedRows.reduce((sum, row) => sum + row.totalComputeSpendUsd, 0),
  );
  const totalObservedSettlements = sortedRows.reduce(
    (sum, row) => sum + row.observedSettlementCount,
    0,
  );

  return {
    rows: sortedRows,
    availableVerticals,
    mostEfficientAgent,
    avgBaseRateUsd,
    avgComputeCostUsd,
    avgPlatformFeeUsd,
    avgComputeSharePct,
    totalProcurementSpendUsd,
    totalPlatformFeesUsd,
    totalComputeSpendUsd,
    totalObservedSettlements,
  };
}
