import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SEED_AGENTS, SEED_SETTLEMENTS, SEED_TASKS } from '../data/seedData';
import type { DispatchTask, SettlementRecord } from '../types/marketplace';
import {
  buildDailyTaskHeatmap,
  formatHourLabel,
  toMondayFirstDayIndex,
} from './taskHeatmap';

describe('Daily Task Frequency Heatmap Engine', () => {
  it('always produces a 7x24 (168-cell) matrix and deduplicates taskIds across tasks and settlements', () => {
    const result = buildDailyTaskHeatmap(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS);

    assert.equal(result.cells.length, 168);
    assert.equal(result.dailyTotals.length, 7);
    assert.equal(result.hourlyTotals.length, 24);

    // Every unique taskId across SEED_TASKS and SEED_SETTLEMENTS is counted exactly once
    const uniqueTaskIds = new Set([
      ...SEED_TASKS.map((t) => t.id),
      ...SEED_SETTLEMENTS.map((s) => s.taskId),
    ]);
    assert.equal(result.totalTasks, uniqueTaskIds.size);

    const sumOfCells = result.cells.reduce((sum, cell) => sum + cell.taskCount, 0);
    assert.equal(sumOfCells, result.totalTasks);

    const sumOfDays = result.dailyTotals.reduce((sum, d) => sum + d.taskCount, 0);
    assert.equal(sumOfDays, result.totalTasks);

    const sumOfHours = result.hourlyTotals.reduce((sum, h) => sum + h.taskCount, 0);
    assert.equal(sumOfHours, result.totalTasks);
  });

  it('accurately identifies peak single slot, 3-hour peak window, and off-peak maintenance window', () => {
    // 2026-11-18 is a Wednesday (UTC day 3 -> Monday-first index 2)
    const syntheticSettlements: SettlementRecord[] = [
      {
        id: 'stl-1',
        taskId: 'dsp-h1',
        taskTitle: 'Peak Task 1',
        agentName: 'LedgerHawk Cloud FinOps',
        provider: 'Strata Telemetry Inc.',
        vertical: 'FinOps & Treasury',
        settledAt: '2026-11-18T14:10:00Z',
        status: 'settled',
        grossUsd: 100,
        platformFeeUsd: 12,
        providerPayoutUsd: 88,
        slaVerified: true,
      },
      {
        id: 'stl-2',
        taskId: 'dsp-h2',
        taskTitle: 'Peak Task 2',
        agentName: 'LedgerHawk Cloud FinOps',
        provider: 'Strata Telemetry Inc.',
        vertical: 'FinOps & Treasury',
        settledAt: '2026-11-18T14:45:00Z',
        status: 'settled',
        grossUsd: 120,
        platformFeeUsd: 14.4,
        providerPayoutUsd: 105.6,
        slaVerified: true,
      },
      {
        id: 'stl-3',
        taskId: 'dsp-h3',
        taskTitle: 'Peak Task 3',
        agentName: 'LedgerHawk Cloud FinOps',
        provider: 'Strata Telemetry Inc.',
        vertical: 'FinOps & Treasury',
        settledAt: '2026-11-18T15:20:00Z',
        status: 'settled',
        grossUsd: 90,
        platformFeeUsd: 10.8,
        providerPayoutUsd: 79.2,
        slaVerified: true,
      },
      {
        id: 'stl-4',
        taskId: 'dsp-h4',
        taskTitle: 'Peak Task 4',
        agentName: 'Covenant MSA Redliner',
        provider: 'LexForge Systems',
        vertical: 'Legal & Contracts',
        settledAt: '2026-11-18T16:05:00Z',
        status: 'settled',
        grossUsd: 150,
        platformFeeUsd: 18,
        providerPayoutUsd: 132,
        slaVerified: true,
      },
    ];

    const result = buildDailyTaskHeatmap([], syntheticSettlements, SEED_AGENTS);
    assert.equal(result.totalTasks, 4);
    assert.equal(result.maxCellCount, 2);
    assert.ok(result.peakCell);
    assert.equal(result.peakCell.dayLabel, 'Wed');
    assert.equal(result.peakCell.hour, 14);
    assert.equal(result.peakCell.taskCount, 2);
    assert.equal(result.peakCell.utilizationPct, 100);
    assert.equal(result.peakCell.escrowVolumeUsd, 220);
    assert.equal(result.peakCell.topVertical, 'FinOps & Treasury');

    assert.ok(result.peakHourWindow);
    assert.equal(result.peakHourWindow.label, '14:00–17:00 UTC');
    assert.equal(result.peakHourWindow.taskCount, 4);
    assert.equal(result.peakHourWindow.sharePct, 100);

    assert.ok(result.quietestWindow);
    assert.equal(result.quietestWindow.taskCount, 0);
    assert.match(result.capacityAdvisory, /Pre-warm \+1/);
  });

  it('filters accurately by vertical and rolling time window (7d vs 30d vs all)', () => {
    const allRes = buildDailyTaskHeatmap(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS, {
      window: 'all',
    });
    const monthRes = buildDailyTaskHeatmap(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS, {
      window: 30,
    });
    const weekRes = buildDailyTaskHeatmap(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS, {
      window: 7,
    });
    const finopsRes = buildDailyTaskHeatmap(SEED_TASKS, SEED_SETTLEMENTS, SEED_AGENTS, {
      vertical: 'FinOps & Treasury',
      window: 'all',
    });

    assert.ok(allRes.totalTasks >= monthRes.totalTasks);
    assert.ok(monthRes.totalTasks >= weekRes.totalTasks);
    assert.ok(weekRes.totalTasks > 0);
    assert.ok(finopsRes.totalTasks > 0 && finopsRes.totalTasks < allRes.totalTasks);
    assert.ok(finopsRes.fleetConcurrencyCapacity < allRes.fleetConcurrencyCapacity);
    for (const cell of finopsRes.cells) {
      if (cell.taskCount > 0) {
        assert.equal(cell.topVertical, 'FinOps & Treasury');
      }
    }
  });

  it('handles empty datasets cleanly without NaN or zero-division errors', () => {
    const emptyTasks: DispatchTask[] = [];
    const emptySettlements: SettlementRecord[] = [];
    const result = buildDailyTaskHeatmap(emptyTasks, emptySettlements, SEED_AGENTS);

    assert.equal(result.cells.length, 168);
    assert.equal(result.totalTasks, 0);
    assert.equal(result.maxCellCount, 0);
    assert.equal(result.activeSlotsCount, 0);
    assert.equal(result.peakCell, null);
    assert.equal(result.peakHourWindow, null);
    assert.equal(result.quietestWindow, null);
    assert.ok(result.fleetConcurrencyCapacity > 0);
    assert.match(result.capacityAdvisory, /No dispatches recorded/);
  });

  it('maps Monday-first day indices and formats hour labels deterministically', () => {
    assert.equal(toMondayFirstDayIndex(1), 0); // Mon
    assert.equal(toMondayFirstDayIndex(6), 5); // Sat
    assert.equal(toMondayFirstDayIndex(0), 6); // Sun
    assert.equal(formatHourLabel(0), '00:00');
    assert.equal(formatHourLabel(9), '09:00');
    assert.equal(formatHourLabel(23), '23:00');
  });
});
