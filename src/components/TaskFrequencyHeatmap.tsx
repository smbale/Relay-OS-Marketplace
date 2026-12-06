import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { RotateCcw } from 'lucide-react';
import type {
  AgentListing,
  AgentVertical,
  DispatchTask,
  SettlementRecord,
} from '../types/marketplace';
import {
  buildDailyTaskHeatmap,
  DAY_LABELS,
  type HeatmapCell,
  type HeatmapWindow,
} from '../engine/taskHeatmap';

interface TaskFrequencyHeatmapProps {
  tasks: DispatchTask[];
  settlements: SettlementRecord[];
  agents: AgentListing[];
}

const VERTICAL_OPTIONS: Array<{ value: AgentVertical | 'all'; label: string }> = [
  { value: 'all', label: 'All Verticals' },
  { value: 'Compliance & Audit', label: 'Compliance & Audit' },
  { value: 'FinOps & Treasury', label: 'FinOps & Treasury' },
  { value: 'Legal & Contracts', label: 'Legal & Contracts' },
  { value: 'Supply Chain', label: 'Supply Chain' },
  { value: 'Clinical & Life Sciences', label: 'Clinical & Life Sciences' },
];

const WINDOW_OPTIONS: Array<{ value: HeatmapWindow; label: string }> = [
  { value: 'all', label: 'All History' },
  { value: 30, label: '30d' },
  { value: 7, label: '7d' },
];

const INTENSITY_PALETTE = ['#dbeafe', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e3a8a'] as const;
const EMPTY_CELL_FILL = '#f1f5f9';

function cellKey(cell: Pick<HeatmapCell, 'dayIndex' | 'hour'>): string {
  return `${cell.dayIndex}-${cell.hour}`;
}

export function TaskFrequencyHeatmap({
  tasks,
  settlements,
  agents,
}: TaskFrequencyHeatmapProps) {
  const [windowFilter, setWindowFilter] = useState<HeatmapWindow>('all');
  const [verticalFilter, setVerticalFilter] = useState<AgentVertical | 'all'>('all');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(960);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const heatmap = useMemo(
    () =>
      buildDailyTaskHeatmap(tasks, settlements, agents, {
        vertical: verticalFilter,
        window: windowFilter,
      }),
    [tasks, settlements, agents, verticalFilter, windowFilter],
  );

  // Measure available container width for crisp D3 SVG responsiveness
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(660, Math.floor(el.clientWidth));
      setContainerWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
    };

    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const cellsByKey = useMemo(() => {
    const map = new Map<string, HeatmapCell>();
    for (const c of heatmap.cells) {
      map.set(cellKey(c), c);
    }
    return map;
  }, [heatmap.cells]);

  const activeKey = hoveredKey ?? pinnedKey;
  const inspectedCell: HeatmapCell | null = activeKey
    ? (cellsByKey.get(activeKey) ?? heatmap.peakCell)
    : heatmap.peakCell;
  const isPinned = Boolean(pinnedKey && !hoveredKey && cellsByKey.has(pinnedKey));
  const isHovered = Boolean(hoveredKey && cellsByKey.has(hoveredKey));

  // Render D3.js 7x24 heatmap SVG
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || heatmap.totalTasks === 0) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = containerWidth;
    const margin = { top: 34, right: 86, bottom: 14, left: 46 };
    const innerWidth = Math.max(480, width - margin.left - margin.right);
    const cellRowHeight = 30;
    const innerHeight = DAY_LABELS.length * cellRowHeight;
    const height = innerHeight + margin.top + margin.bottom;

    svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', width)
      .attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const hours = d3.range(24).map(String);
    const xScale = d3.scaleBand<string>().domain(hours).range([0, innerWidth]).padding(0.11);
    const yScale = d3
      .scaleBand<string>()
      .domain([...DAY_LABELS])
      .range([0, innerHeight])
      .padding(0.14);

    const getCellFill = (d: HeatmapCell) => {
      if (d.taskCount === 0) return EMPTY_CELL_FILL;
      if (heatmap.maxCellCount <= 1) return INTENSITY_PALETTE[2];
      const idx = Math.min(
        INTENSITY_PALETTE.length - 1,
        Math.max(0, Math.round(((d.taskCount - 1) / (heatmap.maxCellCount - 1)) * (INTENSITY_PALETTE.length - 1))),
      );
      return INTENSITY_PALETTE[idx];
    };

    // Highlight 3-hour peak utilization band along the top header rail
    if (heatmap.peakHourWindow) {
      const peakHours = [
        heatmap.peakHourWindow.startHour,
        (heatmap.peakHourWindow.startHour + 1) % 24,
        (heatmap.peakHourWindow.startHour + 2) % 24,
      ];
      g.append('g')
        .attr('class', 'peak-window-markers')
        .selectAll('rect')
        .data(peakHours)
        .join('rect')
        .attr('x', (h) => xScale(String(h)) ?? 0)
        .attr('y', -6)
        .attr('width', xScale.bandwidth())
        .attr('height', 3)
        .attr('rx', 1.5)
        .attr('fill', '#1d4ed8');
    }

    // Top X-axis (UTC hours)
    const xAxis = d3
      .axisTop(xScale)
      .tickValues(hours.filter((h) => Number(h) % 2 === 0))
      .tickFormat((d) => `${String(Number(d)).padStart(2, '0')}h`)
      .tickSize(0)
      .tickPadding(10);

    const xAxisGroup = g.append('g').attr('class', 'heatmap-x-axis').call(xAxis);
    xAxisGroup.select('.domain').remove();
    xAxisGroup
      .selectAll('text')
      .attr('fill', '#64748b')
      .style('font-size', '11px')
      .style('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace')
      .style('font-variant-numeric', 'tabular-nums');

    // Left Y-axis (Mon-Sun)
    const yAxis = d3.axisLeft(yScale).tickSize(0).tickPadding(10);
    const yAxisGroup = g.append('g').attr('class', 'heatmap-y-axis').call(yAxis);
    yAxisGroup.select('.domain').remove();
    yAxisGroup
      .selectAll('text')
      .attr('fill', '#475569')
      .style('font-size', '11px')
      .style('font-weight', '500');

    const isDarkFill = (fill: string) =>
      fill === '#3b82f6' || fill === '#1d4ed8' || fill === '#1e3a8a';

    // 168 Heatmap cells
    const cellGroups = g
      .append('g')
      .attr('class', 'heatmap-cells')
      .selectAll('g')
      .data(heatmap.cells)
      .join('g')
      .attr(
        'transform',
        (d) => `translate(${xScale(String(d.hour)) ?? 0},${yScale(d.dayLabel) ?? 0})`,
      );

    const bw = xScale.bandwidth();
    const bh = yScale.bandwidth();

    cellGroups
      .append('rect')
      .attr('class', 'heatmap-cell')
      .attr('data-testid', (d) => `heatmap-cell-${d.dayLabel}-${d.hour}`)
      .attr('data-count', (d) => String(d.taskCount))
      .attr('data-utilization', (d) => String(d.utilizationPct))
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr(
        'aria-label',
        (d) =>
          `${d.dayLabel} ${d.hourLabel} UTC: ${d.taskCount} ${d.taskCount === 1 ? 'task' : 'tasks'}, ${d.utilizationPct}% peak intensity`,
      )
      .attr('width', bw)
      .attr('height', bh)
      .attr('rx', 3)
      .attr('fill', (d) => getCellFill(d))
      .attr('stroke', (d) => {
        const key = cellKey(d);
        if (key === pinnedKey || key === hoveredKey) return '#0f172a';
        return d.taskCount === 0 ? '#e2e8f0' : 'transparent';
      })
      .attr('stroke-width', (d) => {
        const key = cellKey(d);
        return key === pinnedKey || key === hoveredKey ? 1.75 : 0.75;
      })
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => {
        setHoveredKey(cellKey(d));
      })
      .on('mouseleave', () => {
        setHoveredKey(null);
      })
      .on('focus', (_event, d) => {
        setHoveredKey(cellKey(d));
      })
      .on('blur', () => {
        setHoveredKey(null);
      })
      .on('click', (_event, d) => {
        const nextKey = cellKey(d);
        setPinnedKey((prev) => (prev === nextKey ? null : nextKey));
      })
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const nextKey = cellKey(d);
          setPinnedKey((prev) => (prev === nextKey ? null : nextKey));
        }
      });

    // Inline counts inside populated cells when cell width allows crisp legibility
    if (bw >= 20) {
      cellGroups
        .filter((d) => d.taskCount > 0)
        .append('text')
        .attr('x', bw / 2)
        .attr('y', bh / 2)
        .attr('dy', '0.35em')
        .attr('text-anchor', 'middle')
        .attr('pointer-events', 'none')
        .attr('fill', (d) => (isDarkFill(getCellFill(d)) ? '#ffffff' : '#1e3a8a'))
        .style('font-size', '10px')
        .style('font-weight', '600')
        .style('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace')
        .style('font-variant-numeric', 'tabular-nums')
        .text((d) => String(d.taskCount));
    }

    // Right-hand daily total column + subtle proportional bar
    const maxDaily = Math.max(1, d3.max(heatmap.dailyTotals, (d) => d.taskCount) ?? 1);
    const barScale = d3.scaleLinear().domain([0, maxDaily]).range([0, 34]);
    const rightCol = g.append('g').attr('transform', `translate(${innerWidth + 14}, 0)`);

    rightCol
      .append('text')
      .attr('x', 0)
      .attr('y', -10)
      .attr('fill', '#64748b')
      .style('font-size', '10px')
      .style('font-weight', '600')
      .text('Daily');

    const dayTotalRows = rightCol
      .selectAll('g')
      .data(heatmap.dailyTotals)
      .join('g')
      .attr('transform', (d) => `translate(0, ${yScale(d.dayLabel) ?? 0})`);

    dayTotalRows
      .append('rect')
      .attr('x', 0)
      .attr('y', bh / 2 - 3)
      .attr('width', (d) => barScale(d.taskCount))
      .attr('height', 6)
      .attr('rx', 2)
      .attr('fill', '#93c5fd');

    dayTotalRows
      .append('text')
      .attr('x', 42)
      .attr('y', bh / 2)
      .attr('dy', '0.35em')
      .attr('fill', '#334155')
      .style('font-size', '11px')
      .style('font-weight', '600')
      .style('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace')
      .style('font-variant-numeric', 'tabular-nums')
      .text((d) => String(d.taskCount));
  }, [heatmap, containerWidth, hoveredKey, pinnedKey]);

  return (
    <section
      aria-label="Daily task frequency heatmap"
      data-testid="dispatch-task-heatmap"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header + Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Daily Task Frequency &amp; Peak Utilization
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Hourly dispatch density (UTC) across days of week for enterprise agent capacity planning
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="sr-only" htmlFor="heatmap-vertical-select">
            Filter heatmap by vertical
          </label>
          <select
            id="heatmap-vertical-select"
            data-testid="heatmap-vertical-select"
            value={verticalFilter}
            onChange={(e) => {
              setVerticalFilter(e.target.value as AgentVertical | 'all');
              setPinnedKey(null);
            }}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {VERTICAL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div
            role="tablist"
            aria-label="Heatmap time window"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                role="tab"
                aria-selected={windowFilter === opt.value}
                data-testid={`heatmap-window-${opt.value}`}
                onClick={() => {
                  setWindowFilter(opt.value);
                  setPinnedKey(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  windowFilter === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Capacity Planning Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
        <div className="px-5 py-3 bg-slate-50/90">
          <p className="text-[11px] font-medium text-slate-500">Peak 3h Window</p>
          <p
            data-testid="heatmap-peak-window"
            className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums"
          >
            {heatmap.peakHourWindow ? heatmap.peakHourWindow.label : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {heatmap.peakHourWindow
              ? `${heatmap.peakHourWindow.taskCount} tasks (${heatmap.peakHourWindow.sharePct}% share)`
              : 'No active dispatches'}
          </p>
        </div>

        <div className="px-5 py-3 bg-slate-50/90">
          <p className="text-[11px] font-medium text-slate-500">Peak Single Slot</p>
          <p
            data-testid="heatmap-peak-slot"
            className="mt-0.5 text-sm font-semibold text-blue-700 font-mono tabular-nums"
          >
            {heatmap.peakCell
              ? `${heatmap.peakCell.dayLabel} ${heatmap.peakCell.hourLabel} UTC`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {heatmap.peakCell
              ? `${heatmap.peakCell.taskCount} ${heatmap.peakCell.taskCount === 1 ? 'task' : 'tasks'} · $${heatmap.peakCell.escrowVolumeUsd.toFixed(0)} volume`
              : '0 tasks'}
          </p>
        </div>

        <div className="px-5 py-3 bg-slate-50/90">
          <p className="text-[11px] font-medium text-slate-500">Off-Peak Maintenance Window</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums">
            {heatmap.quietestWindow ? heatmap.quietestWindow.label : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {heatmap.quietestWindow
              ? `${heatmap.quietestWindow.taskCount} tasks (${heatmap.quietestWindow.sharePct}% share)`
              : 'Awaiting telemetry'}
          </p>
        </div>

        <div className="px-5 py-3 bg-slate-50/90">
          <p className="text-[11px] font-medium text-slate-500">Fleet Concurrency Capacity</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums">
            {heatmap.fleetConcurrencyCapacity} parallel slots
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {heatmap.totalTasks} tasks across {heatmap.activeSlotsCount} active slots
          </p>
        </div>
      </div>

      {/* D3 Heatmap Canvas or Empty State */}
      {heatmap.totalTasks === 0 ? (
        <div className="p-10 text-center" data-testid="heatmap-empty-state">
          <p className="text-sm font-medium text-slate-900">
            No dispatches recorded for this filter scope
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Expand the time window or switch back to All Verticals to inspect full hourly
            utilization patterns.
          </p>
          <button
            type="button"
            onClick={() => {
              setVerticalFilter('all');
              setWindowFilter('all');
              setPinnedKey(null);
            }}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="px-5 pt-4 pb-3">
            <p className="sm:hidden text-[11px] text-slate-500 mb-2">
              Scroll horizontally to inspect all 24 UTC hours
            </p>
            <div ref={wrapperRef} className="w-full overflow-x-auto">
              <svg
                ref={svgRef}
                role="img"
                aria-label="D3 daily task frequency heatmap showing agent dispatch density by day of week and UTC hour"
                className="block select-none"
                data-testid="d3-heatmap-svg"
              />
            </div>

            {/* Legend Row */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <div className="flex items-center gap-2">
                <span className="inline-block w-3 h-0.5 rounded bg-blue-700" aria-hidden="true" />
                <span>Top bar marks peak 3-hour utilization window</span>
              </div>
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                <span>0</span>
                <span
                  className="inline-block w-3.5 h-3.5 rounded-[2px] border border-slate-200"
                  style={{ backgroundColor: EMPTY_CELL_FILL }}
                  aria-hidden="true"
                />
                {INTENSITY_PALETTE.map((hex) => (
                  <span
                    key={hex}
                    className="inline-block w-3.5 h-3.5 rounded-[2px]"
                    style={{ backgroundColor: hex }}
                    aria-hidden="true"
                  />
                ))}
                <span>
                  {heatmap.maxCellCount} {heatmap.maxCellCount === 1 ? 'task/hr' : 'tasks/hr'}
                </span>
              </div>
            </div>
          </div>

          {/* Slot Inspector + Capacity Advisory Footer */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center md:justify-between gap-3 text-xs">
            <div
              data-testid="heatmap-slot-inspector"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700"
            >
              {inspectedCell ? (
                <>
                  <span className="font-semibold text-slate-900">
                    {isHovered ? 'Inspecting' : isPinned ? 'Pinned Slot' : 'Peak Slot'}:
                  </span>
                  <span className="font-mono tabular-nums text-blue-700 font-semibold">
                    {inspectedCell.dayLabel} {inspectedCell.hourLabel} UTC
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {inspectedCell.taskCount}{' '}
                    {inspectedCell.taskCount === 1 ? 'task' : 'tasks'} ({inspectedCell.utilizationPct}
                    % peak)
                  </span>
                  {inspectedCell.taskCount > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono tabular-nums">
                        ${inspectedCell.escrowVolumeUsd.toFixed(2)} escrow
                      </span>
                      {inspectedCell.topVertical && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-600">{inspectedCell.topVertical}</span>
                        </>
                      )}
                    </>
                  )}
                  {isPinned && (
                    <button
                      type="button"
                      onClick={() => setPinnedKey(null)}
                      className="ml-1 text-blue-700 hover:text-blue-800 font-medium underline underline-offset-2 whitespace-nowrap"
                    >
                      Clear pin
                    </button>
                  )}
                </>
              ) : (
                <span className="text-slate-500">Click any hour cell to inspect slot details</span>
              )}
            </div>

            <p
              data-testid="heatmap-capacity-advisory"
              className="text-xs text-slate-600 md:text-right max-w-xl"
            >
              <span className="font-semibold text-slate-800">Capacity Advisory: </span>
              {heatmap.capacityAdvisory}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
