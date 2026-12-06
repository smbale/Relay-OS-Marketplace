import { useMemo } from 'react';
import type {
  AgentListing,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';
import {
  computeTaskPerformance,
  formatCompletionDuration,
} from '../engine/taskPerformance';

interface TaskPerformanceCardProps {
  tasks: DispatchTask[];
  settlements?: SettlementRecord[];
  agents: AgentListing[];
}

export function TaskPerformanceCard({
  tasks,
  settlements = [],
  agents,
}: TaskPerformanceCardProps) {
  const metrics = useMemo(
    () => computeTaskPerformance(tasks, settlements, agents, { windowDays: 30 }),
    [tasks, settlements, agents],
  );

  const successStatus = useMemo(() => {
    if (metrics.successRatePct === null) {
      return {
        label: 'No finalized runs',
        textClass: 'text-slate-500',
        barClass: 'bg-slate-300',
      };
    }
    if (metrics.successRatePct >= 95) {
      return {
        label: 'Nominal SLA',
        textClass: 'text-emerald-700',
        barClass: 'bg-emerald-600',
      };
    }
    if (metrics.successRatePct >= 85) {
      return {
        label: 'Monitor',
        textClass: 'text-amber-700',
        barClass: 'bg-amber-500',
      };
    }
    return {
      label: 'Below target',
      textClass: 'text-red-700',
      barClass: 'bg-red-600',
    };
  }, [metrics.successRatePct]);

  const timeDeltaLabel = useMemo(() => {
    if (metrics.completionTimeDeltaSec === null) return null;
    const absVal = Math.abs(metrics.completionTimeDeltaSec);
    if (absVal < 0.5) {
      return {
        text: 'Flat vs prior 30d',
        toneClass: 'text-slate-500',
      };
    }
    const formatted = formatCompletionDuration(absVal);
    if (metrics.completionTimeDeltaSec < 0) {
      return {
        text: `-${formatted} faster vs prior 30d`,
        toneClass: 'text-emerald-700',
      };
    }
    return {
      text: `+${formatted} slower vs prior 30d`,
      toneClass: 'text-amber-700',
    };
  }, [metrics.completionTimeDeltaSec]);

  const successDeltaLabel = useMemo(() => {
    if (metrics.successRateDeltaPct === null) return null;
    if (Math.abs(metrics.successRateDeltaPct) < 0.1) {
      return {
        text: 'Flat vs prior 30d',
        toneClass: 'text-slate-500',
      };
    }
    if (metrics.successRateDeltaPct > 0) {
      return {
        text: `+${metrics.successRateDeltaPct.toFixed(1)} pts vs prior 30d`,
        toneClass: 'text-emerald-700',
      };
    }
    return {
      text: `${metrics.successRateDeltaPct.toFixed(1)} pts vs prior 30d`,
      toneClass: 'text-amber-700',
    };
  }, [metrics.successRateDeltaPct]);

  return (
    <section
      aria-label="Task Performance"
      data-testid="task-performance-card"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Task Performance</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Average completion speed and dispatch reliability over the last 30 days
          </p>
        </div>
        <div
          className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap"
          data-testid="task-perf-window-summary"
        >
          Last 30 days <span aria-hidden="true">·</span> {metrics.finalizedCount} finalized{' '}
          {metrics.finalizedCount === 1 ? 'dispatch' : 'dispatches'}
        </div>
      </div>

      {metrics.finalizedCount === 0 ? (
        <div
          className="px-5 py-6 text-center text-xs text-slate-500"
          data-testid="task-perf-empty"
        >
          No finalized agent dispatches recorded in the last 30 days.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Metric 1: Average Completion Time */}
          <div className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">Average Completion Time</p>
              {timeDeltaLabel && (
                <span
                  className={`text-xs font-mono tabular-nums ${timeDeltaLabel.toneClass}`}
                  data-testid="task-perf-time-delta"
                >
                  {timeDeltaLabel.text}
                </span>
              )}
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <p
                className="text-2xl font-semibold text-slate-900 font-mono tabular-nums"
                data-testid="task-perf-avg-time"
              >
                {metrics.avgCompletionTimeFormatted}
              </p>
              <span className="text-xs text-slate-500">per completed dispatch</span>
            </div>

            <p className="mt-2.5 text-xs text-slate-500 font-mono tabular-nums">
              {metrics.succeededCount} completed{' '}
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>{' '}
              {metrics.inProgressCount} in progress
            </p>
          </div>

          {/* Metric 2: 30-Day Success Rate */}
          <div className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">Dispatch Success Rate</p>
              {successDeltaLabel && (
                <span
                  className={`text-xs font-mono tabular-nums ${successDeltaLabel.toneClass}`}
                  data-testid="task-perf-success-delta"
                >
                  {successDeltaLabel.text}
                </span>
              )}
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <p
                className="text-2xl font-semibold text-slate-900 font-mono tabular-nums"
                data-testid="task-perf-success-rate"
              >
                {metrics.successRatePct !== null ? `${metrics.successRatePct.toFixed(1)}%` : '—'}
              </p>
              <span className={`text-xs font-medium ${successStatus.textClass}`}>
                {successStatus.label}
              </span>
            </div>

            <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <div
                className="w-full sm:flex-1 sm:min-w-[80px] h-1.5 bg-slate-100 rounded-full overflow-hidden"
                role="progressbar"
                aria-label="30-day dispatch success rate"
                aria-valuenow={metrics.successRatePct ?? 0}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${successStatus.barClass}`}
                  style={{ width: `${Math.min(100, Math.max(0, metrics.successRatePct ?? 0))}%` }}
                />
              </div>
              <span
                className="text-xs text-slate-500 font-mono tabular-nums sm:whitespace-nowrap"
                data-testid="task-perf-outcome-breakdown"
              >
                {metrics.succeededCount} succeeded <span aria-hidden="true">·</span>{' '}
                {metrics.failedOrRefundedCount} failed/refunded
                {metrics.slaVerifiedRatePct !== null && (
                  <>
                    {' '}
                    <span aria-hidden="true">·</span> {metrics.slaVerifiedRatePct.toFixed(0)}% SLA
                  </>
                )}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
