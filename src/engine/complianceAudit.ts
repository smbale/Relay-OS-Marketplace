import type {
  A2ATaskState,
  AgentListing,
  AgentVertical,
  ComplianceStandard,
  SlaTier,
} from '../types/marketplace';

export type PolicyId =
  | 'POL-AUTH-01'
  | 'POL-IAM-02'
  | 'POL-FIN-03'
  | 'POL-PAY-04'
  | 'POL-SLA-05'
  | 'POL-VER-06';

export type PolicyStatus = 'compliant' | 'warning' | 'non-compliant';
export type PolicyRollupStatus = PolicyStatus | 'idle';

export interface DatabaseDispatchRecord {
  id: string;
  organizationDomain: string;
  createdByUid: string;
  title: string;
  objective: string;
  vertical: AgentVertical | string;
  state: A2ATaskState;
  slaTier: SlaTier;
  primaryAgentId: string;
  primaryAgentName: string;
  escrowUsd: number;
  platformFeeUsd: number;
  providerPayoutUsd: number;
  progressPct: number;
  stripePaymentIntentId: string;
  stripePaymentStatus:
    | 'unconfigured'
    | 'requires_payment_method'
    | 'requires_capture'
    | 'succeeded'
    | 'canceled';
  createdAt: string;
  updatedAt: string;
}

export interface EnterpriseSecurityPolicy {
  id: PolicyId;
  category: 'Identity' | 'Governance' | 'Financial' | 'Compliance';
  name: string;
  description: string;
}

export interface PolicyCheckResult {
  policyId: PolicyId;
  policyName: string;
  category: EnterpriseSecurityPolicy['category'];
  status: PolicyStatus;
  evidence: string;
}

export interface TaskComplianceEvaluation {
  record: DatabaseDispatchRecord;
  overallStatus: PolicyStatus;
  passedCount: number;
  warningCount: number;
  failedCount: number;
  adherencePct: number;
  checks: PolicyCheckResult[];
}

export interface EnterprisePolicySummary {
  policy: EnterpriseSecurityPolicy;
  overallStatus: PolicyRollupStatus;
  totalEvaluated: number;
  compliantCount: number;
  warningCount: number;
  nonCompliantCount: number;
  adherencePct: number;
}

export interface ComplianceAuditSummary {
  totalTasksAudited: number;
  compliantTasks: number;
  warningTasks: number;
  nonCompliantTasks: number;
  overallAdherencePct: number;
  compliantPolicyCount: number;
  totalPolicyCount: number;
  openFindingsCount: number;
  policies: EnterprisePolicySummary[];
  evaluations: TaskComplianceEvaluation[];
}

export const ENTERPRISE_SECURITY_POLICIES: readonly EnterpriseSecurityPolicy[] = [
  {
    id: 'POL-AUTH-01',
    category: 'Identity',
    name: 'Corporate Domain Isolation',
    description:
      'Every task record must be strictly scoped to the verified corporate Google Workspace domain and exclude consumer email providers.',
  },
  {
    id: 'POL-IAM-02',
    category: 'Identity',
    name: 'Operator Attribution & Audit Trail',
    description:
      'Task records must bind an authenticated enterprise operator UID with immutable creation and monotonic update timestamps.',
  },
  {
    id: 'POL-FIN-03',
    category: 'Financial',
    name: 'Escrow Split Integrity (12% / 88%)',
    description:
      'Escrow totals must stay within authorized enterprise ceilings ($10–$50,000) with exact 12% platform fee and 88% provider payout allocation.',
  },
  {
    id: 'POL-PAY-04',
    category: 'Financial',
    name: 'Stripe Payment Authorization & Settlement',
    description:
      'Active and completed tasks must carry a verified Stripe PaymentIntent whose status aligns with the A2A task lifecycle.',
  },
  {
    id: 'POL-SLA-05',
    category: 'Governance',
    name: 'A2A Lifecycle & SLA Governance',
    description:
      'Task progression and terminal states must remain consistent without unhandled failures or incomplete completion handoffs.',
  },
  {
    id: 'POL-VER-06',
    category: 'Compliance',
    name: 'Regulated Vertical & Agent Attestation',
    description:
      'Assigned autonomous agents must hold mandatory compliance attestations (SOC2-Type2, HIPAA for Clinical, Zero-Data-Retention/ISO-42001 for regulated verticals).',
  },
] as const;

const CONSUMER_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'zoho.com',
  'gmx.com',
  'mail.com',
  'fastmail.com',
  'hey.com',
  'tutanota.com',
  'tuta.io',
]);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function getRequiredComplianceForVertical(vertical: string): {
  requiredAll: ComplianceStandard[];
  requiredAny?: ComplianceStandard[];
} {
  if (vertical === 'Clinical & Life Sciences') {
    return { requiredAll: ['SOC2-Type2', 'HIPAA'] };
  }
  if (
    vertical === 'Compliance & Audit' ||
    vertical === 'FinOps & Treasury' ||
    vertical === 'Legal & Contracts'
  ) {
    return {
      requiredAll: ['SOC2-Type2'],
      requiredAny: ['Zero-Data-Retention', 'ISO-42001'],
    };
  }
  return { requiredAll: ['SOC2-Type2'] };
}

function evaluateDomainIsolation(
  record: DatabaseDispatchRecord,
  expectedDomain: string,
): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[0];
  const recordDomain = (record.organizationDomain || '').trim().toLowerCase();
  const targetDomain = (expectedDomain || '').trim().toLowerCase();

  if (!recordDomain || CONSUMER_EMAIL_DOMAINS.has(recordDomain)) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Domain "${recordDomain || 'missing'}" violates corporate workspace isolation policy.`,
    };
  }

  if (targetDomain && recordDomain !== targetDomain) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Cross-tenant mismatch: record domain "${recordDomain}" does not match "${targetDomain}".`,
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `Verified corporate workspace domain "${recordDomain}" isolated from consumer accounts.`,
  };
}

function evaluateOperatorAttribution(record: DatabaseDispatchRecord): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[1];
  const uid = (record.createdByUid || '').trim();
  const createdMs = Date.parse(record.createdAt);
  const updatedMs = Date.parse(record.updatedAt);

  if (!uid) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: 'Missing authenticated operator UID on persisted task record.',
    };
  }

  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `Operator ${uid.slice(0, 12)} recorded, but server audit timestamps are pending synchronization.`,
    };
  }

  if (updatedMs < createdMs) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: 'Audit timestamp anomaly: updatedAt precedes createdAt.',
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `Attributed to UID ${uid.slice(0, 12)}… with monotonic server audit timestamps.`,
  };
}

function evaluateEscrowIntegrity(record: DatabaseDispatchRecord): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[2];
  const escrow = Number(record.escrowUsd);
  const fee = Number(record.platformFeeUsd);
  const payout = Number(record.providerPayoutUsd);

  if (!Number.isFinite(escrow) || escrow < 10 || escrow > 50000) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Escrow $${Number.isFinite(escrow) ? escrow.toFixed(2) : 'NaN'} is outside authorized enterprise limits ($10–$50,000).`,
    };
  }

  const expectedFee = round2(escrow * 0.12);
  const expectedPayout = round2(escrow - expectedFee);
  const sumDelta = Math.abs(round2(fee + payout) - round2(escrow));
  const feeDelta = Math.abs(round2(fee) - expectedFee);
  const payoutDelta = Math.abs(round2(payout) - expectedPayout);

  if (sumDelta > 0.02 || feeDelta > 0.02 || payoutDelta > 0.02) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Escrow split drift detected: $${escrow.toFixed(2)} recorded as $${fee.toFixed(2)} fee + $${payout.toFixed(2)} payout (expected $${expectedFee.toFixed(2)} / $${expectedPayout.toFixed(2)}).`,
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `Escrow $${escrow.toFixed(2)} verified: $${fee.toFixed(2)} platform fee (12%) + $${payout.toFixed(2)} provider payout (88%).`,
  };
}

function evaluateStripePayment(record: DatabaseDispatchRecord): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[3];
  const piId = (record.stripePaymentIntentId || '').trim();
  const payStatus = record.stripePaymentStatus;
  const hasValidPi = piId.startsWith('pi_');

  if (payStatus === 'unconfigured') {
    if (record.state === 'completed') {
      return {
        policyId: policy.id,
        policyName: policy.name,
        category: policy.category,
        status: 'non-compliant',
        evidence: 'Task marked completed without an authorized Stripe escrow PaymentIntent.',
      };
    }
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: 'Stripe gateway unconfigured at dispatch time; escrow hold recorded off-gateway.',
    };
  }

  if (payStatus === 'requires_payment_method') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `PaymentIntent ${piId || 'pending'} awaits enterprise payment method confirmation.`,
    };
  }

  if (!hasValidPi) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Payment status "${payStatus}" reported without a valid Stripe PaymentIntent reference.`,
    };
  }

  if (record.state === 'completed' && payStatus !== 'succeeded') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Completed task still has Stripe status "${payStatus}" instead of "succeeded" (${piId}).`,
    };
  }

  if (record.state === 'canceled' && payStatus !== 'canceled') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `Canceled task has Stripe status "${payStatus}"; verify escrow void for ${piId}.`,
    };
  }

  if (
    (record.state === 'working' ||
      record.state === 'matched' ||
      record.state === 'submitted' ||
      record.state === 'input-required') &&
    payStatus === 'canceled'
  ) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Active task (${record.state}) references a canceled PaymentIntent (${piId}).`,
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `Stripe PaymentIntent ${piId} verified in "${payStatus}" state for "${record.state}" task.`,
  };
}

function evaluateLifecycleGovernance(record: DatabaseDispatchRecord): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[4];
  const progress = Number(record.progressPct);

  if (record.state === 'failed') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Task entered terminal "failed" state at ${progress}% completion; SLA incident review required.`,
    };
  }

  if (record.state === 'completed' && progress < 100) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `Task marked "completed" with incomplete progress (${progress}%).`,
    };
  }

  if (record.state === 'input-required') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `Paused at Human-in-the-Loop approval gate (${progress}% complete · ${record.slaTier} SLA).`,
    };
  }

  if (record.state === 'submitted') {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `Awaiting agent dispatch match (${record.slaTier} SLA tier).`,
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `State "${record.state}" aligned with ${progress}% progress under ${record.slaTier} SLA.`,
  };
}

function evaluateVerticalAttestation(
  record: DatabaseDispatchRecord,
  agentsById: Map<string, AgentListing>,
): PolicyCheckResult {
  const policy = ENTERPRISE_SECURITY_POLICIES[5];
  const agent = agentsById.get(record.primaryAgentId);

  if (!agent) {
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'warning',
      evidence: `Agent "${record.primaryAgentId}" is not in the active fleet catalog; manual attestation check needed.`,
    };
  }

  const req = getRequiredComplianceForVertical(record.vertical);
  const held = new Set(agent.compliance);
  const missingAll = req.requiredAll.filter((std) => !held.has(std));
  const missingAny =
    req.requiredAny && !req.requiredAny.some((std) => held.has(std)) ? req.requiredAny : [];

  if (missingAll.length > 0 || missingAny.length > 0) {
    const missingDesc = [
      ...missingAll,
      ...(missingAny.length > 0 ? [`one of (${missingAny.join(' | ')})`] : []),
    ].join(', ');
    return {
      policyId: policy.id,
      policyName: policy.name,
      category: policy.category,
      status: 'non-compliant',
      evidence: `${agent.name} lacks mandatory ${record.vertical} attestation: ${missingDesc}.`,
    };
  }

  return {
    policyId: policy.id,
    policyName: policy.name,
    category: policy.category,
    status: 'compliant',
    evidence: `${agent.name} attested for ${record.vertical} (${agent.compliance.join(', ')}).`,
  };
}

export function evaluateTaskCompliance(
  record: DatabaseDispatchRecord,
  expectedDomain: string,
  agents: AgentListing[],
): TaskComplianceEvaluation {
  const agentsById = new Map(agents.map((a) => [a.id, a]));
  const checks: PolicyCheckResult[] = [
    evaluateDomainIsolation(record, expectedDomain),
    evaluateOperatorAttribution(record),
    evaluateEscrowIntegrity(record),
    evaluateStripePayment(record),
    evaluateLifecycleGovernance(record),
    evaluateVerticalAttestation(record, agentsById),
  ];

  const passedCount = checks.filter((c) => c.status === 'compliant').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const failedCount = checks.filter((c) => c.status === 'non-compliant').length;

  const overallStatus: PolicyStatus =
    failedCount > 0 ? 'non-compliant' : warningCount > 0 ? 'warning' : 'compliant';

  const adherencePct = Math.round((passedCount / checks.length) * 1000) / 10;

  return {
    record,
    overallStatus,
    passedCount,
    warningCount,
    failedCount,
    adherencePct,
    checks,
  };
}

export function buildComplianceAuditSummary(
  records: DatabaseDispatchRecord[],
  expectedDomain: string,
  agents: AgentListing[],
): ComplianceAuditSummary {
  const evaluations = records.map((record) =>
    evaluateTaskCompliance(record, expectedDomain, agents),
  );

  const totalTasksAudited = evaluations.length;
  const compliantTasks = evaluations.filter((e) => e.overallStatus === 'compliant').length;
  const warningTasks = evaluations.filter((e) => e.overallStatus === 'warning').length;
  const nonCompliantTasks = evaluations.filter((e) => e.overallStatus === 'non-compliant').length;

  const policies: EnterprisePolicySummary[] = ENTERPRISE_SECURITY_POLICIES.map((policy) => {
    const policyChecks = evaluations
      .map((ev) => ev.checks.find((c) => c.policyId === policy.id))
      .filter((c): c is PolicyCheckResult => Boolean(c));

    const totalEvaluated = policyChecks.length;
    const compliantCount = policyChecks.filter((c) => c.status === 'compliant').length;
    const warningCount = policyChecks.filter((c) => c.status === 'warning').length;
    const nonCompliantCount = policyChecks.filter((c) => c.status === 'non-compliant').length;

    let overallStatus: PolicyRollupStatus = 'idle';
    if (totalEvaluated > 0) {
      if (nonCompliantCount > 0) {
        overallStatus = 'non-compliant';
      } else if (warningCount > 0) {
        overallStatus = 'warning';
      } else {
        overallStatus = 'compliant';
      }
    }

    const adherencePct =
      totalEvaluated === 0 ? 0 : Math.round((compliantCount / totalEvaluated) * 1000) / 10;

    return {
      policy,
      overallStatus,
      totalEvaluated,
      compliantCount,
      warningCount,
      nonCompliantCount,
      adherencePct,
    };
  });

  const totalChecks = totalTasksAudited * ENTERPRISE_SECURITY_POLICIES.length;
  const totalPassedChecks = evaluations.reduce((sum, ev) => sum + ev.passedCount, 0);
  const openFindingsCount = evaluations.reduce(
    (sum, ev) => sum + ev.failedCount + ev.warningCount,
    0,
  );

  const overallAdherencePct =
    totalChecks === 0 ? 0 : Math.round((totalPassedChecks / totalChecks) * 1000) / 10;

  const compliantPolicyCount = policies.filter((p) => p.overallStatus === 'compliant').length;

  return {
    totalTasksAudited,
    compliantTasks,
    warningTasks,
    nonCompliantTasks,
    overallAdherencePct,
    compliantPolicyCount,
    totalPolicyCount: ENTERPRISE_SECURITY_POLICIES.length,
    openFindingsCount,
    policies,
    evaluations,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportComplianceAuditCsv(evaluations: TaskComplianceEvaluation[]): string {
  const headers = [
    'Task ID',
    'Title',
    'Vertical',
    'Agent',
    'State',
    'Escrow USD',
    'Overall Status',
    'Adherence %',
    ...ENTERPRISE_SECURITY_POLICIES.map((p) => `${p.id} (${p.name})`),
  ];

  const rows = evaluations.map((ev) => [
    ev.record.id,
    ev.record.title,
    ev.record.vertical,
    ev.record.primaryAgentName,
    ev.record.state,
    ev.record.escrowUsd.toFixed(2),
    ev.overallStatus,
    ev.adherencePct.toFixed(1),
    ...ENTERPRISE_SECURITY_POLICIES.map((policy) => {
      const check = ev.checks.find((c) => c.policyId === policy.id);
      return check ? `${check.status}: ${check.evidence}` : 'n/a';
    }),
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
