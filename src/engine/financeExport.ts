import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import { roundCurrency } from './dispatch';

export type FinanceExportScope = 'combined' | 'settlements' | 'micropayments';

export interface FinanceExportOptions {
  scope?: FinanceExportScope;
  organizationDomain?: string;
  statusFilter?: string;
  generatedAtIso?: string;
}

export interface FinanceExportResult {
  csv: string;
  filename: string;
  scope: FinanceExportScope;
  settlementCount: number;
  micropaymentCount: number;
  totalRows: number;
  totalSettledSettlementUsd: number;
  totalPlatformFeeUsd: number;
  totalProviderPayoutUsd: number;
  totalMicropaymentUsd: number;
  combinedTotalUsd: number;
}

export const FINANCE_CSV_HEADERS = [
  'Record Type',
  'Record ID',
  'Timestamp (UTC)',
  'Organization Domain',
  'Reference / Task ID',
  'Description',
  'Agent Name',
  'Provider',
  'Vertical',
  'Payment Rail / Protocol',
  'External Transaction Ref',
  'Status',
  'SLA Verified',
  'Gross Amount (USD)',
  'Platform Fee (USD)',
  'Provider Payout (USD)',
  'Settlement Asset',
  'Atomic Units',
] as const;

const FORMULA_TRIGGER_REGEX = /^[\t\r ]*[=+\-@]/;

/**
 * Escapes a single CSV field per RFC-4180 and neutralizes spreadsheet formula injection
 * on free-text fields while leaving numeric values untouched.
 */
export function escapeFinanceCsvCell(
  value: string | number | boolean | null | undefined,
  options: { numeric?: boolean } = {},
): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (!options.numeric && FORMULA_TRIGGER_REGEX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFinanceCsvFilename(
  scope: FinanceExportScope,
  organizationDomain?: string,
  generatedAtIso?: string,
): string {
  const prefix =
    scope === 'settlements'
      ? 'relay-settlements'
      : scope === 'micropayments'
        ? 'relay-micropayments'
        : 'relay-finance-ledger';

  const safeDomain = (organizationDomain ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  const parsedDate = generatedAtIso ? new Date(generatedAtIso) : new Date();
  const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const dateStamp = safeDate.toISOString().slice(0, 10);

  return safeDomain
    ? `${prefix}-${safeDomain}-${dateStamp}.csv`
    : `${prefix}-${dateStamp}.csv`;
}

interface UnifiedFinanceRow {
  sortMs: number;
  cells: Array<{ value: string | number; numeric?: boolean }>;
}

/**
 * Builds a unified, finance-team-ready RFC-4180 CSV containing escrow settlement records,
 * MPP/x402 micropayment receipts, and a bottom reconciliation summary row.
 */
export function buildFinanceLedgerCsv(
  settlements: SettlementRecord[],
  micropayments: MicropaymentReceipt[],
  options: FinanceExportOptions = {},
): FinanceExportResult {
  const scope: FinanceExportScope = options.scope ?? 'combined';
  const orgDomain = (options.organizationDomain ?? '').trim();

  const includedSettlements = scope === 'micropayments' ? [] : settlements;
  const includedMicropayments = scope === 'settlements' ? [] : micropayments;

  const rows: UnifiedFinanceRow[] = [];

  let totalSettledSettlementUsd = 0;
  let totalPlatformFeeUsd = 0;
  let totalProviderPayoutUsd = 0;
  let totalMicropaymentUsd = 0;

  for (const rec of includedSettlements) {
    const gross = Number.isFinite(rec.grossUsd) ? rec.grossUsd : 0;
    const fee = Number.isFinite(rec.platformFeeUsd) ? rec.platformFeeUsd : 0;
    const payout = Number.isFinite(rec.providerPayoutUsd) ? rec.providerPayoutUsd : 0;

    if (rec.status === 'settled') {
      totalSettledSettlementUsd += gross;
      totalPlatformFeeUsd += fee;
      totalProviderPayoutUsd += payout;
    }

    const railLabel = rec.stripePaymentIntentId ? 'Stripe Manual-Capture Escrow' : 'Relay Escrow Ledger';
    const sortMs = Date.parse(rec.settledAt) || 0;

    rows.push({
      sortMs,
      cells: [
        { value: 'Escrow Settlement' },
        { value: rec.id },
        { value: rec.settledAt },
        { value: orgDomain },
        { value: rec.taskId },
        { value: rec.taskTitle },
        { value: rec.agentName },
        { value: rec.provider },
        { value: rec.vertical },
        { value: railLabel },
        { value: rec.stripePaymentIntentId ?? '' },
        { value: rec.status },
        { value: rec.slaVerified ? 'Yes' : 'No' },
        { value: gross.toFixed(2), numeric: true },
        { value: fee.toFixed(2), numeric: true },
        { value: payout.toFixed(2), numeric: true },
        { value: 'USD' },
        { value: '' },
      ],
    });
  }

  for (const mpy of includedMicropayments) {
    const amount = Number.isFinite(mpy.amountUsd) ? mpy.amountUsd : 0;
    const settledPayout = mpy.status === 'settled' ? amount : 0;

    if (mpy.status === 'settled') {
      totalMicropaymentUsd += amount;
      totalProviderPayoutUsd += amount;
    }

    const railLabel = `${mpy.protocol} (${mpy.rail} / ${mpy.network})`;
    const sortMs = Date.parse(mpy.timestamp) || 0;

    rows.push({
      sortMs,
      cells: [
        { value: 'Micropayment Receipt' },
        { value: mpy.id },
        { value: mpy.timestamp },
        { value: orgDomain },
        { value: `${mpy.mcpServerSlug}/${mpy.toolName}` },
        { value: `Pay-per-call: ${mpy.mcpServerSlug} / ${mpy.toolName}` },
        { value: mpy.agentName },
        { value: mpy.provider },
        { value: mpy.vertical },
        { value: railLabel },
        { value: mpy.transactionRef },
        { value: mpy.status },
        { value: 'N/A' },
        { value: amount.toFixed(4), numeric: true },
        { value: '0.0000', numeric: true },
        { value: settledPayout.toFixed(4), numeric: true },
        { value: mpy.asset },
        { value: mpy.atomicUnits },
      ],
    });
  }

  // Chronological newest-first for finance reconciliation
  rows.sort((a, b) => b.sortMs - a.sortMs);

  const roundedSettledSettlementUsd = roundCurrency(totalSettledSettlementUsd);
  const roundedPlatformFeeUsd = roundCurrency(totalPlatformFeeUsd);
  const roundedMicropaymentUsd = Number(totalMicropaymentUsd.toFixed(4));
  const roundedProviderPayoutUsd = Number(totalProviderPayoutUsd.toFixed(4));
  const combinedTotalUsd = Number((roundedSettledSettlementUsd + roundedMicropaymentUsd).toFixed(4));

  const filterNote =
    options.statusFilter && options.statusFilter !== 'all'
      ? `Settlement status filter: ${options.statusFilter}`
      : 'All settlement statuses';

  const summaryCells: Array<{ value: string | number; numeric?: boolean }> = [
    { value: 'SUMMARY' },
    { value: '' },
    { value: options.generatedAtIso ?? '' },
    { value: orgDomain },
    { value: `${includedSettlements.length} settlements / ${includedMicropayments.length} micropayments` },
    { value: `Settled Totals (${filterNote})` },
    { value: '' },
    { value: '' },
    { value: '' },
    { value: scope },
    { value: '' },
    { value: 'reconciled' },
    { value: '' },
    { value: combinedTotalUsd.toFixed(4), numeric: true },
    { value: roundedPlatformFeeUsd.toFixed(2), numeric: true },
    { value: roundedProviderPayoutUsd.toFixed(4), numeric: true },
    { value: 'USD' },
    { value: '' },
  ];

  const lines = [
    FINANCE_CSV_HEADERS.map((h) => escapeFinanceCsvCell(h)).join(','),
    ...rows.map((row) =>
      row.cells.map((cell) => escapeFinanceCsvCell(cell.value, { numeric: cell.numeric })).join(','),
    ),
    summaryCells
      .map((cell) => escapeFinanceCsvCell(cell.value, { numeric: cell.numeric }))
      .join(','),
  ];

  return {
    csv: lines.join('\n'),
    filename: buildFinanceCsvFilename(scope, orgDomain, options.generatedAtIso),
    scope,
    settlementCount: includedSettlements.length,
    micropaymentCount: includedMicropayments.length,
    totalRows: includedSettlements.length + includedMicropayments.length,
    totalSettledSettlementUsd: roundedSettledSettlementUsd,
    totalPlatformFeeUsd: roundedPlatformFeeUsd,
    totalProviderPayoutUsd: roundedProviderPayoutUsd,
    totalMicropaymentUsd: roundedMicropaymentUsd,
    combinedTotalUsd,
  };
}
