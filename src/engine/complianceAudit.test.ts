import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComplianceAuditSummary,
  evaluateTaskCompliance,
  exportComplianceAuditCsv,
  type DatabaseDispatchRecord,
} from './complianceAudit.ts';
import { SEED_AGENTS } from '../data/seedData.ts';

function makeCompliantRecord(
  overrides: Partial<DatabaseDispatchRecord> = {},
): DatabaseDispatchRecord {
  return {
    id: 'dsp-9101',
    organizationDomain: 'acme-corp.com',
    createdByUid: 'uid-ops-001',
    title: 'SOX 404 Ledger Control Verification',
    objective: 'Reconcile Q3 general ledger entries against SEC EDGAR disclosures.',
    vertical: 'Compliance & Audit',
    state: 'completed',
    slaTier: 'priority',
    primaryAgentId: 'agt-veritas-soc2',
    primaryAgentName: 'Veritas SOC2 Auditor',
    escrowUsd: 200,
    platformFeeUsd: 24,
    providerPayoutUsd: 176,
    progressPct: 100,
    stripePaymentIntentId: 'pi_3RelayCompliant9101',
    stripePaymentStatus: 'succeeded',
    createdAt: '2026-04-10T10:00:00.000Z',
    updatedAt: '2026-04-10T10:15:00.000Z',
    ...overrides,
  };
}

describe('Compliance Audit Engine', () => {
  it('marks a fully compliant Firestore dispatch record as 100% compliant across all 6 policies', () => {
    const record = makeCompliantRecord();
    const evaluation = evaluateTaskCompliance(record, 'acme-corp.com', SEED_AGENTS);

    assert.equal(evaluation.overallStatus, 'compliant');
    assert.equal(evaluation.passedCount, 6);
    assert.equal(evaluation.warningCount, 0);
    assert.equal(evaluation.failedCount, 0);
    assert.equal(evaluation.adherencePct, 100);
  });

  it('surfaces warning indicators for unconfigured Stripe gateway and HITL input-required pauses', () => {
    const record = makeCompliantRecord({
      id: 'dsp-9102',
      state: 'input-required',
      progressPct: 68,
      stripePaymentIntentId: '',
      stripePaymentStatus: 'unconfigured',
    });

    const evaluation = evaluateTaskCompliance(record, 'acme-corp.com', SEED_AGENTS);
    assert.equal(evaluation.overallStatus, 'warning');
    assert.equal(evaluation.failedCount, 0);
    assert.equal(evaluation.warningCount, 2);

    const payCheck = evaluation.checks.find((c) => c.policyId === 'POL-PAY-04');
    const slaCheck = evaluation.checks.find((c) => c.policyId === 'POL-SLA-05');
    assert.equal(payCheck?.status, 'warning');
    assert.equal(slaCheck?.status, 'warning');
  });

  it('flags non-compliant findings for domain mismatch, escrow split drift, failed SLA, and missing HIPAA attestation', () => {
    const record = makeCompliantRecord({
      id: 'dsp-9103',
      organizationDomain: 'gmail.com',
      vertical: 'Clinical & Life Sciences',
      primaryAgentId: 'agt-covenant-legal', // Legal agent without HIPAA
      primaryAgentName: 'Covenant MSA Redliner',
      state: 'failed',
      progressPct: 45,
      escrowUsd: 200,
      platformFeeUsd: 10, // drifted from 12% ($24)
      providerPayoutUsd: 190,
      stripePaymentIntentId: 'pi_3Canceled',
      stripePaymentStatus: 'canceled',
    });

    const evaluation = evaluateTaskCompliance(record, 'acme-corp.com', SEED_AGENTS);
    assert.equal(evaluation.overallStatus, 'non-compliant');

    const byId = new Map(evaluation.checks.map((c) => [c.policyId, c]));
    assert.equal(byId.get('POL-AUTH-01')?.status, 'non-compliant');
    assert.equal(byId.get('POL-FIN-03')?.status, 'non-compliant');
    assert.equal(byId.get('POL-SLA-05')?.status, 'non-compliant');
    assert.equal(byId.get('POL-VER-06')?.status, 'non-compliant');
  });

  it('builds aggregate organization compliance summary and exports valid CSV', () => {
    const records: DatabaseDispatchRecord[] = [
      makeCompliantRecord({ id: 'dsp-9101' }),
      makeCompliantRecord({
        id: 'dsp-9102',
        state: 'input-required',
        progressPct: 50,
        stripePaymentIntentId: 'pi_3Hold9102',
        stripePaymentStatus: 'requires_capture',
      }),
      makeCompliantRecord({
        id: 'dsp-9103',
        state: 'completed',
        progressPct: 100,
        stripePaymentIntentId: '',
        stripePaymentStatus: 'unconfigured',
      }),
    ];

    const summary = buildComplianceAuditSummary(records, 'acme-corp.com', SEED_AGENTS);

    assert.equal(summary.totalTasksAudited, 3);
    assert.equal(summary.compliantTasks, 1);
    assert.equal(summary.warningTasks, 1);
    assert.equal(summary.nonCompliantTasks, 1);
    assert.equal(summary.totalPolicyCount, 6);
    assert.equal(summary.openFindingsCount, 2); // 1 warning (POL-SLA-05) + 1 non-compliant (POL-PAY-04)

    const payPolicy = summary.policies.find((p) => p.policy.id === 'POL-PAY-04');
    const slaPolicy = summary.policies.find((p) => p.policy.id === 'POL-SLA-05');
    const authPolicy = summary.policies.find((p) => p.policy.id === 'POL-AUTH-01');
    assert.equal(payPolicy?.overallStatus, 'non-compliant');
    assert.equal(slaPolicy?.overallStatus, 'warning');
    assert.equal(authPolicy?.overallStatus, 'compliant');

    const csv = exportComplianceAuditCsv(summary.evaluations);
    const lines = csv.split('\n');
    assert.equal(lines.length, 4);
    assert.match(lines[0], /POL-AUTH-01/);
    assert.match(lines[1], /dsp-9101/);
  });

  it('returns idle policy rollups cleanly when the database has zero task records', () => {
    const summary = buildComplianceAuditSummary([], 'acme-corp.com', SEED_AGENTS);

    assert.equal(summary.totalTasksAudited, 0);
    assert.equal(summary.overallAdherencePct, 0);
    assert.equal(summary.openFindingsCount, 0);
    assert.ok(summary.policies.every((p) => p.overallStatus === 'idle'));
  });
});
