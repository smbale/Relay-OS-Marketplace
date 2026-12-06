import { useMemo, useState } from 'react';
import { Activity, Download, Lock, Zap } from 'lucide-react';
import type {
  AgentListing,
  McpServer,
  MicropaymentReceipt,
  SettlementRecord,
} from '../types/marketplace';
import { buildSettlementCsv } from '../engine/dispatch';
import { buildFinanceLedgerCsv, type FinanceExportScope } from '../engine/financeExport';
import { computeSettlementMetricsSummary } from '../engine/settlementSummary';
import type { StripeGatewayConfig } from '../lib/stripeClient';
import { MonthlyRoiChart } from './MonthlyRoiChart';
import { OperationalBurnChart } from './OperationalBurnChart';
import { PayPerCallPanel, type PayPerCallInvokeParams } from './PayPerCallPanel';
import { RevenueDashboard } from './RevenueDashboard';
import { StripeGatewayPanel } from './StripeGatewayPanel';

interface SettlementsViewProps {
  settlements: SettlementRecord[];
  agents: AgentListing[];
  mcpServers: McpServer[];
  micropayments: MicropaymentReceipt[];
  stripeConfig: StripeGatewayConfig | null;
  loadingStripeConfig: boolean;
  organizationDomain: string;
  onCreateCheckoutSession: (
    amountUsd: number,
    label: string,
  ) => Promise<{ ok: boolean; url?: string | null; error?: string }>;
  onExecutePayPerCall: (
    params: PayPerCallInvokeParams,
  ) => Promise<{ ok: boolean; receipt?: MicropaymentReceipt; error?: string; code?: string }>;
}

export function SettlementsView({
  settlements,
  agents,
  mcpServers,
  micropayments,
  stripeConfig,
  loadingStripeConfig,
  organizationDomain,
  onCreateCheckoutSession,
  onExecutePayPerCall,
}: SettlementsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'locked' | 'settled' | 'refunded'>(
    'all',
  );
  const [financeExportScope, setFinanceExportScope] = useState<FinanceExportScope>('combined');
  const [financeExportFeedback, setFinanceExportFeedback] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const summary = useMemo(
    () => computeSettlementMetricsSummary(settlements, micropayments),
    [settlements, micropayments],
  );

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return settlements;
    return settlements.filter((s) => s.status === statusFilter);
  }, [settlements, statusFilter]);

  const financeExportRowCount =
    financeExportScope === 'settlements'
      ? settlements.length
      : financeExportScope === 'micropayments'
        ? micropayments.length
        : settlements.length + micropayments.length;

  const triggerCsvDownload = (csvContent: string, filename: string) => {
    const blob = new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportFinanceCsv = () => {
    const result = buildFinanceLedgerCsv(settlements, micropayments, {
      scope: financeExportScope,
      organizationDomain,
      statusFilter: 'all',
      generatedAtIso: new Date().toISOString(),
    });
    triggerCsvDownload(result.csv, result.filename);
    const scopeSummary =
      financeExportScope === 'settlements'
        ? `${result.settlementCount} settlements`
        : financeExportScope === 'micropayments'
          ? `${result.micropaymentCount} micropayment receipts`
          : `${result.settlementCount} settlements + ${result.micropaymentCount} micropayment receipts`;
    setFinanceExportFeedback(
      `Downloaded ${result.filename} (${scopeSummary} · $${result.combinedTotalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} settled)`,
    );
  };

  const handleExportCsv = () => {
    const csv = buildSettlementCsv(filtered);
    triggerCsvDownload(csv, 'relay-escrow-settlements.csv');
    setExportFeedback(`Exported ${filtered.length} ledger rows to CSV`);
  };

  return (
    <div className="space-y-6">
      {/* Top 3-Card Summary Metrics Row */}
      <section
        aria-label="Settlement summary metrics"
        data-testid="settlement-summary-cards"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Total Escrow Locked</p>
            <Lock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="card-total-escrow-locked"
            className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums tracking-tight"
          >
            $
            {summary.totalEscrowLockedUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {summary.activeSettlementCount} locked escrow
            {summary.activeSettlementCount === 1 ? '' : 's'} · awaiting SLA
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Total Micropayment Spend</p>
            <Zap className="w-4 h-4 text-teal-600 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="card-total-micropayment-spend"
            className="mt-2 text-2xl font-semibold text-teal-700 font-mono tabular-nums tracking-tight"
          >
            $
            {summary.totalMicropaymentSpendUsd.toLocaleString('en-US', {
              minimumFractionDigits: 4,
              maximumFractionDigits: 4,
            })}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {summary.settledMicropaymentCount} settled call
            {summary.settledMicropaymentCount === 1 ? '' : 's'} · {summary.mppCallCount} MPP ·{' '}
            {summary.x402CallCount} x402
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Active Settlements</p>
            <Activity className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="card-active-settlements"
            className="mt-2 text-2xl font-semibold text-blue-700 font-mono tabular-nums tracking-tight"
          >
            {summary.activeSettlementCount.toLocaleString('en-US')}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {summary.settledSettlementCount} settled · {summary.refundedSettlementCount} refunded ·{' '}
            {summary.totalSettlementCount} total
          </p>
        </div>
      </section>

      {/* Finance Team Combined Ledger & Micropayment CSV Export Bar */}
      <section
        aria-label="Finance ledger CSV export"
        data-testid="finance-export-bar"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Finance Ledger &amp; Micropayment Export
            </h2>
            <p className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span>
                {settlements.length} settlement{settlements.length === 1 ? '' : 's'}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                {micropayments.length} micropayment receipt{micropayments.length === 1 ? '' : 's'}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-700 font-medium">
                $
                {(summary.settledGrossUsd + summary.totalMicropaymentSpendUsd).toLocaleString(
                  'en-US',
                  {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  },
                )}{' '}
                total settled
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div
              role="tablist"
              aria-label="Finance CSV export scope"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md"
            >
              {(
                [
                  { id: 'combined', label: 'All Records' },
                  { id: 'settlements', label: 'Settlements' },
                  { id: 'micropayments', label: 'Micropayments' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={financeExportScope === option.id}
                  data-testid={`finance-scope-${option.id}`}
                  onClick={() => {
                    setFinanceExportScope(option.id);
                    setFinanceExportFeedback(null);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    financeExportScope === option.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="export-finance-csv-btn"
              disabled={financeExportRowCount === 0}
              onClick={handleExportFinanceCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download CSV
            </button>
          </div>
        </div>

        {financeExportFeedback && (
          <div
            role="status"
            data-testid="finance-export-feedback"
            className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 text-xs font-mono text-emerald-700 break-all sm:break-normal"
          >
            {financeExportFeedback}
          </div>
        )}
      </section>

      {/* 4-column Escrow Summary Strip */}
      <section
        aria-label="Escrow settlement metrics"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 overflow-hidden"
      >
        <div className="p-5 border-b border-r border-slate-200 lg:border-b-0">
          <p className="text-xs font-medium text-slate-500">Locked in Escrow</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="settlement-locked-total"
          >
            ${summary.totalEscrowLockedUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">Pending A2A task completion</p>
        </div>

        <div className="p-5 border-b border-slate-200 lg:border-b-0 lg:border-r">
          <p className="text-xs font-medium text-slate-500">Settled Volume</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-emerald-700 font-mono tabular-nums"
            data-testid="settlement-settled-total"
          >
            ${summary.settledGrossUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">SLA-verified task payouts</p>
        </div>

        <div className="p-5 border-r border-slate-200">
          <p className="text-xs font-medium text-slate-500">Provider Payouts (88%)</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            ${summary.providerPayoutsUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">Disbursed to agent operators</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Marketplace Fee (12%)</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-blue-700 font-mono tabular-nums"
            data-testid="settlement-fee-total"
          >
            ${summary.platformFeesUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">Orchestration &amp; escrow clearing</p>
        </div>
      </section>

      {/* Recharts Monthly Operational Burn (Escrow + Micropayments) */}
      <OperationalBurnChart settlements={settlements} micropayments={micropayments} />

      {/* Recharts Revenue & Escrow Volume Dashboard */}
      <RevenueDashboard settlements={settlements} />

      {/* Recharts Monthly Agent Payout Trends & Task Success Rate (Enterprise ROI) */}
      <MonthlyRoiChart settlements={settlements} organizationDomain={organizationDomain} />

      {/* Pay-Per-Call Micropayment Rails (MPP & x402) */}
      <PayPerCallPanel
        agents={agents}
        mcpServers={mcpServers}
        micropayments={micropayments}
        onExecutePayPerCall={onExecutePayPerCall}
      />

      {/* Stripe Payment Gateway Controls */}
      <StripeGatewayPanel
        config={stripeConfig}
        loadingConfig={loadingStripeConfig}
        organizationDomain={organizationDomain}
        onCreateCheckoutSession={onCreateCheckoutSession}
      />

      {/* Ledger Table */}
      <section
        aria-label="Escrow settlement ledger"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Outcome-Based Escrow Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automated escrow clearing triggered on verified A2A TaskArtifactUpdateEvent completion
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Filter settlements by status"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
            >
              {(['all', 'locked', 'settled', 'refunded'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize whitespace-nowrap transition-colors ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {exportFeedback && (
          <div className="px-5 py-2 bg-slate-50 border-b border-slate-200 text-xs text-emerald-700" role="status">
            {exportFeedback}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse" data-testid="settlement-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Dispatch</th>
                <th className="py-3 px-4">Agent &amp; Vertical</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Gross USD</th>
                <th className="py-3 px-4 text-right">Platform (12%)</th>
                <th className="py-3 px-4 text-right">Provider Payout</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-4 max-w-[280px]">
                    <p className="font-semibold text-slate-900 truncate">{rec.taskTitle}</p>
                    <p className="font-mono text-slate-500 mt-0.5 truncate">
                      {rec.taskId}
                      {rec.stripePaymentIntentId ? ` · ${rec.stripePaymentIntentId}` : ''}
                    </p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-slate-800">{rec.agentName}</p>
                    <p className="text-slate-500 mt-0.5">{rec.vertical}</p>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`font-medium capitalize ${
                        rec.status === 'settled'
                          ? 'text-emerald-700'
                          : rec.status === 'locked'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {rec.status}
                    </span>
                    <span className="text-slate-400"> · </span>
                    <span className="text-slate-500">
                      {rec.slaVerified ? 'SLA verified' : 'Pending SLA'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    ${rec.grossUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    ${rec.platformFeeUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    ${rec.providerPayoutUsd.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
