import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  MinusCircle,
  Plus,
  RefreshCw,
  Search,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type {
  AgentListing,
  DispatchTask,
  McpServer,
  MicropaymentReceipt,
  ProtocolTraceEvent,
} from '../types/marketplace';
import { SEED_MCP_LATENCY_SAMPLES } from '../data/seedData';
import type { BusinessAccountSession } from '../lib/orgStore';
import {
  fetchOrganizationDispatches,
  persistDispatchAndEscrow,
  subscribeToOrganizationDispatches,
} from '../lib/orgStore';
import {
  buildComplianceAuditSummary,
  exportComplianceAuditCsv,
  type DatabaseDispatchRecord,
  type PolicyId,
  type PolicyRollupStatus,
  type PolicyStatus,
} from '../engine/complianceAudit';
import { ProtocolLatencyCard } from './ProtocolLatencyCard';

interface ComplianceAuditViewProps {
  session: BusinessAccountSession;
  agents: AgentListing[];
  mcpServers?: McpServer[];
  traces?: ProtocolTraceEvent[];
  micropayments?: MicropaymentReceipt[];
  workspaceTasks?: DispatchTask[];
  onOpenRequestModal: () => void;
  initialRecords?: DatabaseDispatchRecord[];
  disableLiveSubscription?: boolean;
}

type TaskFilterStatus = 'all' | PolicyStatus;

function StatusIndicator({ status }: { status: PolicyRollupStatus }) {
  if (status === 'compliant') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Compliant</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Attention</span>
      </span>
    );
  }
  if (status === 'non-compliant') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Non-Compliant</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
      <MinusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>Awaiting Tasks</span>
    </span>
  );
}

function formatAuditTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Pending timestamp';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ComplianceAuditView({
  session,
  agents,
  mcpServers = [],
  traces = [],
  micropayments = [],
  workspaceTasks = [],
  onOpenRequestModal,
  initialRecords,
  disableLiveSubscription = false,
}: ComplianceAuditViewProps) {
  const [records, setRecords] = useState<DatabaseDispatchRecord[]>(initialRecords ?? []);
  const [loading, setLoading] = useState<boolean>(!disableLiveSubscription && !initialRecords);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingWorkspace, setSyncingWorkspace] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    initialRecords ? new Date().toISOString() : null,
  );

  const [statusFilter, setStatusFilter] = useState<TaskFilterStatus>('all');
  const [selectedPolicyId, setSelectedPolicyId] = useState<PolicyId | null>(null);
  const [search, setSearch] = useState('');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (disableLiveSubscription) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    const unsubscribe = subscribeToOrganizationDispatches(
      session,
      (nextRecords) => {
        setRecords(nextRecords);
        setLoading(false);
        setErrorMessage(null);
        setLastSyncedAt(new Date().toISOString());
      },
      (errMsg) => {
        setLoading(false);
        setErrorMessage(errMsg);
      },
    );

    return () => {
      unsubscribe();
    };
  }, [session, disableLiveSubscription]);

  const handleManualRefresh = useCallback(async () => {
    if (disableLiveSubscription) return;
    setRefreshing(true);
    setErrorMessage(null);
    try {
      const fresh = await fetchOrganizationDispatches(session);
      setRecords(fresh);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to refresh task records from Firestore.',
      );
    } finally {
      setRefreshing(false);
    }
  }, [session, disableLiveSubscription]);

  const syncableActiveTasks = useMemo(() => {
    const persistedIds = new Set(records.map((r) => r.id));
    return workspaceTasks.filter(
      (task) =>
        !persistedIds.has(task.id) &&
        (task.state === 'submitted' || task.state === 'matched' || task.state === 'working') &&
        task.escrowUsd >= 10 &&
        task.escrowUsd <= 50000,
    );
  }, [workspaceTasks, records]);

  const handleSyncActiveTasks = async () => {
    if (syncableActiveTasks.length === 0) return;
    setSyncingWorkspace(true);
    setErrorMessage(null);
    try {
      for (const task of syncableActiveTasks) {
        const providerName =
          agents.find((a) => a.id === task.primaryAgentId)?.provider ?? 'Relay Enterprise Fleet';
        await persistDispatchAndEscrow(session, task, providerName);
      }
      if (!disableLiveSubscription) {
        const fresh = await fetchOrganizationDispatches(session);
        setRecords(fresh);
        setLastSyncedAt(new Date().toISOString());
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sync active workspace tasks to database.',
      );
    } finally {
      setSyncingWorkspace(false);
    }
  };

  const summary = useMemo(
    () => buildComplianceAuditSummary(records, session.domain, agents),
    [records, session.domain, agents],
  );

  const filteredEvaluations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.evaluations.filter((ev) => {
      if (statusFilter !== 'all' && ev.overallStatus !== statusFilter) return false;
      if (selectedPolicyId) {
        const matchingCheck = ev.checks.find((c) => c.policyId === selectedPolicyId);
        if (!matchingCheck) return false;
        // When a policy has warnings or violations, prioritize showing affected tasks;
        // if all tasks pass that policy, show all tasks so clicking the row never looks broken.
        const selectedPolicySummary = summary.policies.find(
          (p) => p.policy.id === selectedPolicyId,
        );
        const policyHasFindings =
          (selectedPolicySummary?.nonCompliantCount ?? 0) > 0 ||
          (selectedPolicySummary?.warningCount ?? 0) > 0;
        if (policyHasFindings && matchingCheck.status === 'compliant') {
          return false;
        }
      }
      if (!q) return true;
      return (
        ev.record.id.toLowerCase().includes(q) ||
        ev.record.title.toLowerCase().includes(q) ||
        ev.record.vertical.toLowerCase().includes(q) ||
        ev.record.primaryAgentName.toLowerCase().includes(q) ||
        ev.record.state.toLowerCase().includes(q)
      );
    });
  }, [summary.evaluations, summary.policies, statusFilter, selectedPolicyId, search]);

  const handleExportCsv = () => {
    if (summary.evaluations.length === 0) return;
    const csv = exportComplianceAuditCsv(summary.evaluations);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relay-compliance-audit-${session.domain}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const toggleExpanded = (taskId: string) => {
    setExpandedTaskIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const activePolicyObj = selectedPolicyId
    ? summary.policies.find((p) => p.policy.id === selectedPolicyId) ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Top 4-Column Flat Telemetry Strip */}
      <section
        aria-label="Compliance audit metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500">Database Tasks Audited</p>
          <p
            className="mt-1.5 text-2xl font-mono font-semibold text-slate-900 tabular-nums"
            data-testid="audit-metric-tasks"
          >
            {summary.totalTasksAudited}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            Firestore · {session.domain}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500">Overall Policy Adherence</p>
          <p
            className={`mt-1.5 text-2xl font-mono font-semibold tabular-nums ${
              summary.totalTasksAudited === 0
                ? 'text-slate-400'
                : summary.overallAdherencePct >= 95
                  ? 'text-emerald-700'
                  : summary.overallAdherencePct >= 80
                    ? 'text-amber-700'
                    : 'text-red-700'
            }`}
            data-testid="audit-metric-adherence"
          >
            {summary.totalTasksAudited === 0 ? '—' : `${summary.overallAdherencePct.toFixed(1)}%`}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Across {summary.totalPolicyCount} enterprise security controls
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500">Fully Compliant Policies</p>
          <p
            className="mt-1.5 text-2xl font-mono font-semibold text-slate-900 tabular-nums"
            data-testid="audit-metric-policies"
          >
            {summary.compliantPolicyCount}/{summary.totalPolicyCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.compliantTasks} compliant · {summary.warningTasks} attention ·{' '}
            {summary.nonCompliantTasks} non-compliant
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500">Open Audit Findings</p>
          <p
            className={`mt-1.5 text-2xl font-mono font-semibold tabular-nums ${
              summary.openFindingsCount === 0
                ? 'text-emerald-700'
                : summary.nonCompliantTasks > 0
                  ? 'text-red-700'
                  : 'text-amber-700'
            }`}
            data-testid="audit-metric-findings"
          >
            {summary.openFindingsCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {lastSyncedAt
              ? `Synced ${formatAuditTimestamp(lastSyncedAt)}`
              : 'Live Firestore listener active'}
          </p>
        </div>
      </section>

      {/* Error State Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="bg-white border border-red-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-red-800">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
            <div>
              <p className="font-semibold text-red-900">Unable to load task records from Firestore</p>
              <p className="mt-0.5 text-red-700">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry Query
          </button>
        </div>
      )}

      {/* Protocol Latency Bottleneck Chart (Recharts) */}
      <ProtocolLatencyCard
        mcpServers={mcpServers}
        traces={traces}
        micropayments={micropayments}
        historicalSamples={SEED_MCP_LATENCY_SAMPLES}
      />

      {/* Section 1: Enterprise Security Policy Status Indicators List */}
      <section
        aria-label="Enterprise security policy status indicators"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900">
              Enterprise Security Policy Adherence
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified against Firestore{' '}
              <span className="font-mono text-slate-700">
                organizations/{session.orgId}/dispatches
              </span>{' '}
              · Click a policy row to filter tasks below.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing || disableLiveSubscription}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh DB
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={summary.evaluations.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Audit CSV
            </button>
          </div>
        </div>

        <ul className="divide-y divide-slate-200" data-testid="policy-status-list">
          {summary.policies.map((item) => {
            const isSelected = selectedPolicyId === item.policy.id;
            const barColor =
              item.overallStatus === 'compliant'
                ? 'bg-emerald-600'
                : item.overallStatus === 'warning'
                  ? 'bg-amber-600'
                  : item.overallStatus === 'non-compliant'
                    ? 'bg-red-600'
                    : 'bg-slate-300';

            return (
              <li key={item.policy.id}>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPolicyId((prev) =>
                      prev === item.policy.id ? null : item.policy.id,
                    )
                  }
                  aria-pressed={isSelected}
                  data-testid={`policy-row-${item.policy.id}`}
                  className={`w-full text-left px-5 py-4 transition-colors block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                    isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <StatusIndicator status={item.overallStatus} />
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {item.policy.id}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-500">{item.policy.category}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900">
                        {item.policy.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                        {item.policy.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-4 shrink-0 md:min-w-[230px]">
                      <div className="flex flex-col items-start md:items-end gap-1.5 flex-1 md:flex-initial">
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                          {item.totalEvaluated === 0 ? (
                            <span className="text-slate-500">0 records evaluated</span>
                          ) : (
                            <>
                              <span className="text-slate-700 font-medium">
                                {item.compliantCount}/{item.totalEvaluated} passed
                              </span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={`font-semibold ${
                                  item.overallStatus === 'compliant'
                                    ? 'text-emerald-700'
                                    : item.overallStatus === 'warning'
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                                }`}
                              >
                                {item.adherencePct.toFixed(0)}%
                              </span>
                            </>
                          )}
                        </div>
                        <div
                          className="w-full md:w-36 h-1.5 bg-slate-100 rounded-full overflow-hidden"
                          aria-hidden="true"
                        >
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{
                              width: `${item.totalEvaluated === 0 ? 0 : item.adherencePct}%`,
                            }}
                          />
                        </div>
                        {item.totalEvaluated > 0 &&
                          (item.warningCount > 0 || item.nonCompliantCount > 0) && (
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              {item.nonCompliantCount > 0 && (
                                <span className="text-red-700">
                                  {item.nonCompliantCount} failed
                                </span>
                              )}
                              {item.nonCompliantCount > 0 && item.warningCount > 0 && ' · '}
                              {item.warningCount > 0 && (
                                <span className="text-amber-700">
                                  {item.warningCount} warning
                                </span>
                              )}
                            </p>
                          )}
                      </div>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Section 2: Audited Database Task Records */}
      <section
        aria-label="Audited database task records"
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Audited Database Task Records
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect individual Firestore dispatch tasks and their per-policy security evidence
              </p>
            </div>

            <div
              role="group"
              aria-label="Filter audited tasks by compliance status"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto"
            >
              {(
                [
                  { id: 'all', label: `All (${summary.totalTasksAudited})` },
                  { id: 'compliant', label: `Compliant (${summary.compliantTasks})` },
                  { id: 'warning', label: `Attention (${summary.warningTasks})` },
                  { id: 'non-compliant', label: `Non-Compliant (${summary.nonCompliantTasks})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search audited task records"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by task ID, title, vertical, or assigned agent..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {activePolicyObj && (
              <div className="flex items-center gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-md px-3 py-1.5">
                <span className="font-mono font-semibold">{activePolicyObj.policy.id}</span>
                <span>{activePolicyObj.policy.name}</span>
                <button
                  type="button"
                  onClick={() => setSelectedPolicyId(null)}
                  className="text-blue-700 hover:text-blue-900 underline font-medium ml-1"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-200" aria-busy="true" aria-label="Loading database task records">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-48 bg-slate-200 rounded" />
                  <div className="h-3 w-72 bg-slate-100 rounded" />
                </div>
                <div className="h-4 w-24 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="px-6 py-12 text-center max-w-lg mx-auto" data-testid="audit-empty-state">
            <Database className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              No persisted task records in your organization database yet
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
              Every agent dispatch created under{' '}
              <span className="font-mono text-slate-800">{session.domain}</span> is persisted to
              Firestore and continuously audited against all {summary.totalPolicyCount} enterprise
              security policies above.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenRequestModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Request Agent Dispatch
              </button>
              {syncableActiveTasks.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSyncActiveTasks()}
                  disabled={syncingWorkspace}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                >
                  <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                  {syncingWorkspace
                    ? 'Syncing to Firestore...'
                    : `Sync ${syncableActiveTasks.length} Active Workspace ${syncableActiveTasks.length === 1 ? 'Task' : 'Tasks'}`}
                </button>
              )}
            </div>
          </div>
        ) : filteredEvaluations.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No database task records match the active compliance filter or search query.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200" data-testid="audit-task-table">
            {filteredEvaluations.map((ev) => {
              const isExpanded = Boolean(expandedTaskIds[ev.record.id]);
              return (
                <li key={ev.record.id} data-testid={`audit-task-row-${ev.record.id}`}>
                  <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-slate-50/50 transition-colors">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <StatusIndicator status={ev.overallStatus} />
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {ev.record.id}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-600">{ev.record.vertical}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {ev.record.state} ({ev.record.progressPct}%)
                        </span>
                      </div>

                      <h3 className="mt-1 text-sm font-semibold text-slate-900 truncate">
                        {ev.record.title}
                      </h3>

                      <p className="mt-0.5 text-xs text-slate-500">
                        {ev.record.primaryAgentName} · {ev.record.slaTier} SLA ·{' '}
                        <span className="font-mono tabular-nums text-slate-700">
                          ${ev.record.escrowUsd.toFixed(2)}
                        </span>{' '}
                        escrow · Updated {formatAuditTimestamp(ev.record.updatedAt)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0">
                      <div className="text-left lg:text-right font-mono text-xs tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {ev.passedCount}/{ev.checks.length} policies passed
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {ev.adherencePct.toFixed(0)}% adherence
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpanded(ev.record.id)}
                        aria-expanded={isExpanded}
                        data-testid={`inspect-checks-${ev.record.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>{isExpanded ? 'Hide Checks' : 'Inspect Checks'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div
                      className="bg-slate-50/80 border-t border-slate-200 px-5 py-3"
                      data-testid={`task-checks-panel-${ev.record.id}`}
                    >
                      <ul className="divide-y divide-slate-200/80">
                        {ev.checks.map((check) => (
                          <li
                            key={check.policyId}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:w-72 shrink-0">
                              <StatusIndicator status={check.status} />
                              <span className="font-mono text-[11px] font-semibold text-slate-700">
                                {check.policyId}
                              </span>
                              <span className="font-medium text-slate-900">{check.policyName}</span>
                            </div>
                            <p className="text-slate-600 sm:text-right flex-1 leading-relaxed">
                              {check.evidence}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
