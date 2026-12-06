import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Play,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import type {
  A2ATaskState,
  AgentListing,
  DispatchTask,
  McpServer,
  ProtocolTraceEvent,
  SettlementRecord,
} from '../types/marketplace';
import {
  DEFAULT_ALERT_THRESHOLDS,
  summarizeDispatchAlerts,
  type AlertThresholdConfig,
} from '../engine/dispatchAlerts';
import { filterDispatchTasks, type DispatchStateFilter } from '../engine/dispatchSearch';
import { TopologyGraph } from './TopologyGraph';
import { TaskFrequencyHeatmap } from './TaskFrequencyHeatmap';
import { TaskPerformanceCard } from './TaskPerformanceCard';
import { ResourceForecastingSection } from './ResourceForecastingSection';

interface DispatchViewProps {
  tasks: DispatchTask[];
  agents: AgentListing[];
  mcpServers: McpServer[];
  traces: ProtocolTraceEvent[];
  settlements?: SettlementRecord[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  onOpenRequestModal: () => void;
  onAdvanceTask: (taskId: string) => void;
  onApproveHitl: (taskId: string) => void;
  onRejectHitl: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onRateTask: (taskId: string, rating: number) => void;
  onViewFullTrace: (taskId: string) => void;
  onInspectAgent: (agentId: string) => void;
  onInspectMcp: (serverId: string) => void;
  onSpinUpAgentInstance?: (agentId: string) => void;
}

type DispatchFilter = DispatchStateFilter;

const STATE_LABELS: Record<A2ATaskState, string> = {
  submitted: 'Submitted',
  matched: 'Matched',
  working: 'Working',
  'input-required': 'Approval Required',
  completed: 'Completed',
  failed: 'Failed',
  canceled: 'Canceled',
};

const STATE_TEXT_COLOR: Record<A2ATaskState, string> = {
  submitted: 'text-slate-600',
  matched: 'text-blue-700',
  working: 'text-blue-700',
  'input-required': 'text-amber-700',
  completed: 'text-emerald-700',
  failed: 'text-red-700',
  canceled: 'text-slate-500',
};

const LIFECYCLE_STEPS: { key: A2ATaskState; label: string }[] = [
  { key: 'submitted', label: 'Submitted' },
  { key: 'matched', label: 'A2A Match' },
  { key: 'working', label: 'Working' },
  { key: 'input-required', label: 'HITL Gate' },
  { key: 'completed', label: 'Settled' },
];

export function DispatchView({
  tasks,
  agents,
  mcpServers,
  traces,
  settlements = [],
  selectedTaskId,
  onSelectTask,
  onOpenRequestModal,
  onAdvanceTask,
  onApproveHitl,
  onRejectHitl,
  onCancelTask,
  onRateTask,
  onViewFullTrace,
  onInspectAgent,
  onInspectMcp,
  onSpinUpAgentInstance,
}: DispatchViewProps) {
  const [filter, setFilter] = useState<DispatchFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [thresholds, setThresholds] = useState<AlertThresholdConfig>(DEFAULT_ALERT_THRESHOLDS);
  const [showThresholdConfig, setShowThresholdConfig] = useState(false);

  const alertSummary = useMemo(
    () => summarizeDispatchAlerts(tasks, agents, traces, thresholds),
    [tasks, agents, traces, thresholds],
  );

  const kpis = useMemo(() => {
    const activeCount = tasks.filter(
      (t) => t.state === 'submitted' || t.state === 'matched' || t.state === 'working',
    ).length;
    const hitlCount = tasks.filter((t) => t.state === 'input-required').length;
    const lockedEscrow = tasks
      .filter((t) => t.state !== 'completed' && t.state !== 'canceled' && t.state !== 'failed')
      .reduce((sum, t) => sum + t.escrowUsd, 0);
    const onlineAgents = agents.filter((a) => a.availability !== 'offline').length;
    return { activeCount, hitlCount, lockedEscrow, onlineAgents };
  }, [tasks, agents]);

  const filteredTasks = useMemo(
    () =>
      filterDispatchTasks(tasks, agents, searchQuery, filter, alertSummary.alertsByTaskId),
    [tasks, agents, searchQuery, filter, alertSummary.alertsByTaskId],
  );

  const selectedTask =
    filteredTasks.find((t) => t.id === selectedTaskId) ??
    filteredTasks[0] ??
    tasks.find((t) => t.id === selectedTaskId) ??
    tasks[0] ??
    null;

  const selectedTaskAlert = selectedTask
    ? (alertSummary.alertsByTaskId[selectedTask.id] ?? null)
    : null;

  const taskTraces = useMemo(() => {
    if (!selectedTask) return [];
    return traces.filter((tr) => tr.taskId === selectedTask.id).slice(-4).reverse();
  }, [traces, selectedTask]);

  const activeStepIndex = (state: A2ATaskState) => {
    if (state === 'canceled' || state === 'failed') return -1;
    return LIFECYCLE_STEPS.findIndex((s) => s.key === state);
  };

  return (
    <div className="space-y-6">
      {/* Top 4-column KPI strip (flat surface, vertical dividers, tabular-nums) */}
      <section
        aria-label="Dispatch summary metrics"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Active Dispatches</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="kpi-active-dispatches"
          >
            {kpis.activeCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Running over A2A streams</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Pending Approvals</p>
          <p
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              kpis.hitlCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
            data-testid="kpi-pending-approvals"
          >
            {kpis.hitlCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">A2A input-required gates</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Locked in Escrow</p>
          <p
            className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums"
            data-testid="kpi-locked-escrow"
          >
            ${kpis.lockedEscrow.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Released upon SLA verification</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Online Agent Fleet</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {kpis.onlineAgents}
            <span className="text-sm font-normal text-slate-400"> / {agents.length}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">Verified A2A endpoints ready</p>
        </div>
      </section>

      {/* Rolling 30-Day Task Performance Summary Card */}
      <TaskPerformanceCard tasks={tasks} settlements={settlements} agents={agents} />

      {/* Main 2-column Dispatch Board + Live Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Dispatch Queue */}
        <section
          aria-label="Dispatch queue"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Live Agent Dispatches</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                On-demand tasks matched by capability, MCP bindings, and SLA tier
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Filter dispatches by state"
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md max-w-full"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'approval', label: 'Needs Approval' },
                  {
                    id: 'alerts',
                    label:
                      alertSummary.totalAlertCount > 0
                        ? `Alerts (${alertSummary.totalAlertCount})`
                        : 'Alerts',
                  },
                  { id: 'completed', label: 'Settled' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  data-testid={`dispatch-filter-${tab.id}`}
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    filter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : tab.id === 'alerts' && alertSummary.totalAlertCount > 0
                        ? 'text-orange-700 hover:text-orange-900'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search Bar for Filtering by Task Title or Agent Name */}
          <div className="px-5 py-3 border-b border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                role="searchbox"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by task title or agent name..."
                aria-label="Search dispatches by task title or agent name"
                data-testid="dispatch-search-input"
                className="w-full pl-8 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear dispatch search"
                  data-testid="dispatch-search-clear"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <span
              data-testid="dispatch-search-count"
              className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0"
            >
              {searchQuery.trim().length > 0 || filter !== 'all'
                ? `${filteredTasks.length} of ${tasks.length} shown`
                : `${tasks.length} ${tasks.length === 1 ? 'deployment' : 'deployments'}`}
            </span>
          </div>

          {/* Threshold Alert Policy Strip */}
          <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-slate-600">
                  Alert triggers:{' '}
                  <span className="font-mono tabular-nums text-slate-800">
                    Latency &gt; {thresholds.maxLatencyMs}ms
                  </span>{' '}
                  or{' '}
                  <span className="font-mono tabular-nums text-slate-800">
                    SLA &lt; {thresholds.minSlaCompliancePct}%
                  </span>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span
                  data-testid="dispatch-alert-count-summary"
                  className={`font-mono tabular-nums font-medium ${
                    alertSummary.totalAlertCount > 0 ? 'text-orange-700' : 'text-emerald-700'
                  }`}
                >
                  {alertSummary.totalAlertCount > 0
                    ? `${alertSummary.totalAlertCount} ${alertSummary.totalAlertCount === 1 ? 'task' : 'tasks'} alerted`
                    : 'All tasks nominal'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowThresholdConfig((open) => !open)}
                aria-expanded={showThresholdConfig}
                data-testid="toggle-threshold-config"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showThresholdConfig ? 'Done' : 'Configure'}</span>
              </button>
            </div>

            {showThresholdConfig && (
              <div
                className="pt-2.5 border-t border-slate-200 flex flex-wrap items-end gap-3 text-xs"
                data-testid="threshold-config-panel"
              >
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-slate-600">
                    Max Latency (ms)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={10000}
                    step={25}
                    data-testid="threshold-latency-input"
                    value={thresholds.maxLatencyMs}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next >= 0) {
                        setThresholds((prev) => ({ ...prev, maxLatencyMs: next }));
                      }
                    }}
                    className="w-28 px-2.5 py-1.5 font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-slate-600">
                    Min SLA Compliance (%)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    step={0.5}
                    data-testid="threshold-sla-input"
                    value={thresholds.minSlaCompliancePct}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      if (Number.isFinite(next) && next >= 0 && next <= 100) {
                        setThresholds((prev) => ({ ...prev, minSlaCompliancePct: next }));
                      }
                    }}
                    className="w-28 px-2.5 py-1.5 font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <button
                  type="button"
                  data-testid="reset-threshold-defaults"
                  onClick={() => setThresholds(DEFAULT_ALERT_THRESHOLDS)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                >
                  Reset Defaults (500ms / 95%)
                </button>
              </div>
            )}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="p-10 text-center" data-testid="dispatch-empty-state">
              <p className="text-sm font-medium text-slate-900">
                {searchQuery.trim().length > 0
                  ? `No dispatches match "${searchQuery.trim()}"`
                  : 'No dispatches match this filter'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {searchQuery.trim().length > 0 || filter !== 'all'
                  ? 'Try another task title or agent name, or reset active filters.'
                  : 'Submit a new task request to match and hire a specialist AI agent.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {(searchQuery.trim().length > 0 || filter !== 'all') && (
                  <button
                    type="button"
                    data-testid="dispatch-clear-filters-btn"
                    onClick={() => {
                      setSearchQuery('');
                      setFilter('all');
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                  >
                    Clear Search &amp; Filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenRequestModal}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                >
                  Request Agent
                </button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200" data-testid="dispatch-list">
              {filteredTasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                const taskAlert = alertSummary.alertsByTaskId[task.id];
                return (
                  <li key={task.id} data-testid={`dispatch-item-${task.id}`}>
                    <button
                      type="button"
                      onClick={() => onSelectTask(task.id)}
                      className={`w-full text-left px-5 py-4 transition-colors block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                        isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                            <span className="font-mono text-slate-700">{task.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{task.vertical}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-medium ${STATE_TEXT_COLOR[task.state]}`}>
                              {STATE_LABELS[task.state]}
                            </span>
                            {taskAlert?.triggered && (
                              <span
                                data-testid={`task-alert-badge-${task.id}`}
                                data-alert-severity="orange"
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-orange-800 bg-orange-100 border border-orange-300 rounded whitespace-nowrap"
                              >
                                <AlertTriangle
                                  className="w-3 h-3 text-orange-600 shrink-0"
                                  aria-hidden="true"
                                />
                                {taskAlert.badgeLabel}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-900 truncate">
                            {task.title}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                            <span>{task.primaryAgentName}</span>
                            {task.delegatedAgentIds.length > 0 && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span>+{task.delegatedAgentIds.length} delegated sub-agent</span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono tabular-nums">
                              {task.mcpServerIds.length}{' '}
                              {task.mcpServerIds.length === 1 ? 'MCP server' : 'MCP servers'}
                            </span>
                            {taskAlert && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    taskAlert.latencyBreached
                                      ? 'text-orange-700 font-semibold'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {taskAlert.responseLatencyMs > 0
                                    ? `${taskAlert.responseLatencyMs}ms`
                                    : '—'}
                                </span>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    taskAlert.slaBreached
                                      ? 'text-orange-700 font-semibold'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {taskAlert.slaCompliancePct.toFixed(1)}% SLA
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                            ${task.escrowUsd.toFixed(2)}
                          </p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            {task.surgeMultiplier > 1
                              ? `${task.surgeMultiplier.toFixed(2)}x surge`
                              : '1.00x base'}
                          </p>
                        </div>
                      </div>

                      {/* Quiet progress hairline */}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              task.state === 'input-required'
                                ? 'bg-amber-600'
                                : task.state === 'completed'
                                  ? 'bg-emerald-600'
                                  : task.state === 'canceled'
                                    ? 'bg-slate-400'
                                    : taskAlert?.triggered
                                      ? 'bg-orange-500'
                                      : 'bg-blue-700'
                            }`}
                            style={{ width: `${task.progressPct}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-500 w-9 text-right">
                          {task.progressPct}%
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Selected Dispatch Inspector */}
        <section
          aria-label="Selected dispatch inspector"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          {!selectedTask ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Select a dispatch to inspect its A2A task state and MCP tool bindings.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {/* Header */}
              <div className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono text-slate-700">{selectedTask.id}</span>
                  <div className="flex items-center gap-2">
                    {selectedTaskAlert?.triggered && (
                      <span
                        data-testid="inspector-alert-badge"
                        data-alert-severity="orange"
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-orange-800 bg-orange-100 border border-orange-300 rounded whitespace-nowrap"
                      >
                        <AlertTriangle
                          className="w-3 h-3 text-orange-600 shrink-0"
                          aria-hidden="true"
                        />
                        {selectedTaskAlert.badgeLabel}
                      </span>
                    )}
                    <span className={`font-semibold ${STATE_TEXT_COLOR[selectedTask.state]}`}>
                      {STATE_LABELS[selectedTask.state]}
                    </span>
                  </div>
                </div>
                <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                  {selectedTask.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {selectedTask.objective}
                </p>

                {/* A2A Lifecycle Stepper */}
                <ol
                  aria-label="A2A task lifecycle"
                  className="mt-4 grid grid-cols-5 gap-1.5 text-center"
                >
                  {LIFECYCLE_STEPS.map((step, idx) => {
                    const currentIdx = activeStepIndex(selectedTask.state);
                    const done = currentIdx >= idx && currentIdx !== -1;
                    const isCurrent = currentIdx === idx;
                    return (
                      <li key={step.key} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            isCurrent && selectedTask.state === 'input-required'
                              ? 'bg-amber-600'
                              : isCurrent && selectedTaskAlert?.triggered
                                ? 'bg-orange-500'
                                : done
                                  ? 'bg-blue-700'
                                  : 'bg-slate-200'
                          }`}
                        />
                        <span
                          className={`block text-[11px] truncate ${
                            isCurrent
                              ? 'font-semibold text-slate-900'
                              : done
                                ? 'text-slate-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {step.label}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Threshold Alert Inspector Callout */}
              {selectedTaskAlert?.triggered && (
                <div
                  className="p-5 bg-orange-50/70"
                  role="status"
                  data-testid="inspector-threshold-alert-panel"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="w-4 h-4 text-orange-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-orange-950">
                        Performance &amp; SLA Threshold Alert
                      </p>
                      <ul className="mt-1 space-y-0.5 text-xs text-orange-900">
                        {selectedTaskAlert.reasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                      <div className="mt-3 pt-2.5 border-t border-orange-200/80 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-[11px] text-orange-800/80">Peak Agent Latency</p>
                          <p className="font-mono tabular-nums font-semibold text-orange-950">
                            {selectedTaskAlert.responseLatencyMs}ms{' '}
                            <span className="font-normal text-orange-800/80">
                              (limit {thresholds.maxLatencyMs}ms)
                            </span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-orange-800/80">SLA Compliance</p>
                          <p className="font-mono tabular-nums font-semibold text-orange-950">
                            {selectedTaskAlert.slaCompliancePct.toFixed(1)}%{' '}
                            <span className="font-normal text-orange-800/80">
                              (min {thresholds.minSlaCompliancePct}%)
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Human-in-the-Loop (HITL) Approval Gate when input-required */}
              {selectedTask.state === 'input-required' && selectedTask.hitlGate && (
                <div className="p-5 bg-amber-50/60" data-testid="hitl-approval-panel">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-amber-900">
                        Human Approval Required · {selectedTask.hitlGate.mcpServerSlug}
                      </p>
                      <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                        {selectedTask.hitlGate.summary}
                      </p>

                      <div className="mt-3 bg-white border border-amber-200 rounded p-2.5 overflow-x-auto">
                        <p className="text-[11px] font-mono text-slate-500 mb-1">
                          MCP tools/call · {selectedTask.hitlGate.toolName}
                        </p>
                        <pre className="text-[11px] font-mono text-slate-800 leading-relaxed">
                          {JSON.stringify(selectedTask.hitlGate.payload, null, 2)}
                        </pre>
                      </div>

                      <div className="mt-3.5 flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onApproveHitl(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Approve Action
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectHitl(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Reject &amp; Refund
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Active Execution Controls */}
              {(selectedTask.state === 'submitted' ||
                selectedTask.state === 'matched' ||
                selectedTask.state === 'working') && (
                <div className="px-5 py-3.5 bg-slate-50/70 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs text-slate-600">
                      Escrow locked:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        ${selectedTask.escrowUsd.toFixed(2)}
                      </strong>
                    </span>
                    {selectedTask.stripePaymentIntentId && (
                      <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                        Stripe {selectedTask.stripePaymentIntentId} ·{' '}
                        {selectedTask.stripePaymentStatus ?? 'requires_capture'}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAdvanceTask(selectedTask.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      Advance Step
                    </button>
                    <button
                      type="button"
                      onClick={() => onCancelTask(selectedTask.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Completed Output & Provider Rating */}
              {selectedTask.state === 'completed' && (
                <div className="p-5 bg-emerald-50/40 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-emerald-800">
                      Deliverable Verified &amp; Escrow Settled
                    </p>
                    <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                      {selectedTask.outputSummary}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-emerald-200/60">
                    <span className="text-xs text-slate-600">Rate agent execution</span>
                    <div className="flex items-center gap-1" role="group" aria-label="Rate agent">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (selectedTask.ratingGiven ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Rate ${star} out of 5 stars`}
                            onClick={() => onRateTask(selectedTask.id, star)}
                            className="p-1 rounded hover:bg-emerald-100/70 transition-colors"
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                active ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Canceled Outcome */}
              {selectedTask.state === 'canceled' && selectedTask.outputSummary && (
                <div className="p-5 bg-slate-50">
                  <p className="text-xs font-semibold text-slate-700">Dispatch Canceled</p>
                  <p className="mt-1 text-xs text-slate-600">{selectedTask.outputSummary}</p>
                </div>
              )}

              {/* Multi-Agent Topology Graph */}
              <div className="p-5">
                <TopologyGraph
                  task={selectedTask}
                  agents={agents}
                  mcpServers={mcpServers}
                  onInspectAgent={onInspectAgent}
                  onInspectMcp={onInspectMcp}
                />
              </div>

              {/* Recent Protocol Wire Events */}
              <div className="p-5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-xs font-semibold text-slate-900">Recent Protocol Events</h4>
                  <button
                    type="button"
                    onClick={() => onViewFullTrace(selectedTask.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                  >
                    Inspect Trace
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {taskTraces.length === 0 ? (
                  <p className="text-xs text-slate-500">No protocol events recorded yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {taskTraces.map((ev) => (
                      <li
                        key={ev.id}
                        className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-100 last:border-b-0"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-700 shrink-0">
                            {ev.protocol}
                          </span>
                          <span className="font-mono text-slate-600 truncate">{ev.method}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-slate-500 font-mono tabular-nums">
                          <span
                            className={
                              ev.durationMs > thresholds.maxLatencyMs
                                ? 'text-orange-700 font-semibold'
                                : undefined
                            }
                          >
                            {ev.durationMs}ms
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-300" aria-hidden="true" />
                          <span className="truncate max-w-[110px] text-slate-700">{ev.target}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 7-Day Resource Forecasting & Preemptive Instance Spin-Up (Recharts) */}
      <ResourceForecastingSection
        agents={agents}
        tasks={tasks}
        settlements={settlements}
        onSpinUpAgentInstance={onSpinUpAgentInstance}
      />

      {/* Daily Task Frequency & Peak Utilization Heatmap (D3.js) */}
      <TaskFrequencyHeatmap tasks={tasks} settlements={settlements} agents={agents} />
    </div>
  );
}
