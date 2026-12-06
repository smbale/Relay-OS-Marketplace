import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFinanceCsvFilename,
  buildFinanceLedgerCsv,
  escapeFinanceCsvCell,
  FINANCE_CSV_HEADERS,
} from './financeExport';
import { SEED_MICROPAYMENTS, SEED_SETTLEMENTS } from '../data/seedData';
import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';

test('buildFinanceLedgerCsv exports combined settlements and micropayments with reconciled summary', () => {
  const result = buildFinanceLedgerCsv(SEED_SETTLEMENTS, SEED_MICROPAYMENTS, {
    scope: 'combined',
    organizationDomain: 'acme-corp.com',
    statusFilter: 'all',
    generatedAtIso: '2026-11-23T11:00:00Z',
  });

  assert.equal(result.settlementCount, SEED_SETTLEMENTS.length);
  assert.equal(result.micropaymentCount, SEED_MICROPAYMENTS.length);
  assert.equal(result.totalRows, SEED_SETTLEMENTS.length + SEED_MICROPAYMENTS.length);
  assert.equal(result.filename, 'relay-finance-ledger-acme-corp-com-2026-11-23.csv');

  const lines = result.csv.split('\n');
  // Header + settlement rows + micropayment rows + 1 SUMMARY row
  assert.equal(lines.length, 1 + SEED_SETTLEMENTS.length + SEED_MICROPAYMENTS.length + 1);
  assert.equal(lines[0], FINANCE_CSV_HEADERS.join(','));

  // Verify both record types appear
  assert.ok(lines.some((line) => line.startsWith('Escrow Settlement,')));
  assert.ok(lines.some((line) => line.startsWith('Micropayment Receipt,')));

  // Verify summary row matches expected settled totals
  const summaryLine = lines[lines.length - 1];
  assert.ok(summaryLine.startsWith('SUMMARY,'));
  assert.ok(summaryLine.includes('acme-corp.com'));

  const expectedSettledSettlements = SEED_SETTLEMENTS.filter((s) => s.status === 'settled').reduce(
    (sum, s) => sum + s.grossUsd,
    0,
  );
  const expectedSettledMicropayments = SEED_MICROPAYMENTS.filter(
    (m) => m.status === 'settled',
  ).reduce((sum, m) => sum + m.amountUsd, 0);

  assert.equal(
    result.combinedTotalUsd,
    Number((Math.round(expectedSettledSettlements * 100) / 100 + expectedSettledMicropayments).toFixed(4)),
  );
  assert.ok(!result.csv.includes('NaN'));
});

test('buildFinanceLedgerCsv respects settlements-only and micropayments-only scopes', () => {
  const settlementsOnly = buildFinanceLedgerCsv(SEED_SETTLEMENTS, SEED_MICROPAYMENTS, {
    scope: 'settlements',
    organizationDomain: 'contoso.io',
    generatedAtIso: '2026-11-23T11:00:00Z',
  });
  assert.equal(settlementsOnly.settlementCount, SEED_SETTLEMENTS.length);
  assert.equal(settlementsOnly.micropaymentCount, 0);
  assert.equal(settlementsOnly.filename, 'relay-settlements-contoso-io-2026-11-23.csv');
  assert.ok(!settlementsOnly.csv.includes('Micropayment Receipt,'));

  const micropaymentsOnly = buildFinanceLedgerCsv(SEED_SETTLEMENTS, SEED_MICROPAYMENTS, {
    scope: 'micropayments',
    organizationDomain: 'contoso.io',
    generatedAtIso: '2026-11-23T11:00:00Z',
  });
  assert.equal(micropaymentsOnly.settlementCount, 0);
  assert.equal(micropaymentsOnly.micropaymentCount, SEED_MICROPAYMENTS.length);
  assert.equal(micropaymentsOnly.filename, 'relay-micropayments-contoso-io-2026-11-23.csv');
  assert.ok(!micropaymentsOnly.csv.includes('Escrow Settlement,'));
});

test('escapeFinanceCsvCell neutralizes spreadsheet formula injection and quotes RFC-4180 chars', () => {
  assert.equal(escapeFinanceCsvCell('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(escapeFinanceCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeFinanceCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeFinanceCsvCell('@evil'), "'@evil");
  assert.equal(escapeFinanceCsvCell('Q4 "Audit", Final'), '"Q4 ""Audit"", Final"');
  assert.equal(escapeFinanceCsvCell('-12.50', { numeric: true }), '-12.50');
});

test('buildFinanceLedgerCsv handles special characters, rejected/refunded rows, and empty datasets', () => {
  const trickySettlement: SettlementRecord = {
    id: 'stl-edge-1',
    taskId: 'dsp-edge-1',
    taskTitle: '=HYPERLINK("http://bad"), "Quoted" Audit',
    agentName: 'Veritas SOC2 Auditor',
    provider: 'Kestrel, Inc.',
    vertical: 'Compliance & Audit',
    settledAt: '2026-11-23T09:00:00Z',
    status: 'refunded',
    grossUsd: 100,
    platformFeeUsd: 0,
    providerPayoutUsd: 0,
    slaVerified: false,
    stripePaymentIntentId: 'pi_test_12345',
  };

  const trickyMicropayment: MicropaymentReceipt = {
    ...SEED_MICROPAYMENTS[0],
    id: 'mpy-edge-1',
    status: 'rejected',
    amountUsd: 0.05,
    timestamp: '2026-11-23T10:00:00Z',
  };

  const result = buildFinanceLedgerCsv([trickySettlement], [trickyMicropayment], {
    scope: 'combined',
    generatedAtIso: '2026-11-23T11:00:00Z',
  });

  // Refunded and rejected rows should not inflate settled totals
  assert.equal(result.totalSettledSettlementUsd, 0);
  assert.equal(result.totalMicropaymentUsd, 0);
  assert.equal(result.combinedTotalUsd, 0);

  // Formula cell must be neutralized and RFC-4180 quoted
  assert.ok(result.csv.includes('"\'=HYPERLINK(""http://bad""), ""Quoted"" Audit"'));
  assert.ok(result.csv.includes('"Kestrel, Inc."'));

  // Micropayment (10:00) must sort ahead of settlement (09:00)
  const lines = result.csv.split('\n');
  assert.ok(lines[1].startsWith('Micropayment Receipt,mpy-edge-1'));
  assert.ok(lines[2].startsWith('Escrow Settlement,stl-edge-1'));

  // Empty dataset produces clean header + summary row without NaN
  const empty = buildFinanceLedgerCsv([], [], { generatedAtIso: '2026-11-23T11:00:00Z' });
  assert.equal(empty.totalRows, 0);
  assert.equal(empty.csv.split('\n').length, 2);
  assert.equal(buildFinanceCsvFilename('combined', '', '2026-11-23T11:00:00Z'), 'relay-finance-ledger-2026-11-23.csv');
});
