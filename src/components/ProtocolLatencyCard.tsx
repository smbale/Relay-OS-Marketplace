import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle } from 'lucide-react';
import type {
  McpServer,
  MicropaymentReceipt,
  ProtocolTraceEvent,
} from '../types/marketplace';
import {
  buildProtocolLatencySeries,
  type LatencySeriesDescriptor,
  type LatencyWindow,
  type McpLatencySample,
} from '../engine/protocolLatency';

interface ProtocolLatencyCardProps {
  mcpServers: McpServer[];
  traces: ProtocolTraceEvent[];
  micropayments?: MicropaymentReceipt[];
  historicalSamples?: McpLatencySample[];
}

interface LatencyTooltipItem {
  dataKey?: string;
  value?: number | null;
  color?: string;
}

interface LatencyTooltipProps {
  active?: boolean;
  label?: string;
  payload?: LatencyTooltipItem[];
  serversById: Map<string, LatencySeriesDescriptor>;
  window: LatencyWindow;
}

function ProtocolLatencyTooltip({
  active,
  label,
  payload,
  serversById,
  window,
}: LatencyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const sortedEntries = [...payload]
    .filter((entry) => typeof entry.value === 'number' && Number.isFinite(entry.value))
    .sort((a, b) => Number(b.value ?? 0) - Number(a.value ?? 0));

  if (sortedEntries.length === 0) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 shadow-sm text-xs min-w-[230px]">
      <div className="flex items-center justify-between gap-4 pb-1.5 mb-1.5 border-b border-slate-100">
        <span className="font-semibold text-slate-900">
          {label} {window === '24h' ? 'UTC' : ''}
        </span>
        <span className="text-[11px] text-slate-500">Avg latency</span>
      </div>

      <div className="space-y-1.5">
        {sortedEntries.map((entry) => {
          const id = String(entry.dataKey ?? '');
          const srv = serversById.get(id);
          const ms = Number(entry.value ?? 0);
          return (
            <div key={id} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-slate-700 min-w-0">
                <span
                  className="w-2.5 h-0.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color ?? srv?.color ?? '#0f172a' }}
                  aria-hidden="true"
                />
                <span className="font-mono text-[11px] truncate">{srv?.slug ?? id}</span>
              </span>
              <span
                className={`font-mono tabular-nums font-medium shrink-0 ${
                  ms >= 300
                    ? 'text-red-700'
                    : ms >= 150
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }`}
              >
                {ms}ms
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProtocolLatencyCard({
  mcpServers,
  traces,
  micropayments = [],
  historicalSamples = [],
}: ProtocolLatencyCardProps) {
  const [window, setWindow] = useState<LatencyWindow>('24h');
  const [hiddenServerIds, setHiddenServerIds] = useState<Record<string, boolean>>({});

  const result = useMemo(
    () =>
      buildProtocolLatencySeries(mcpServers, traces, micropayments, historicalSamples, {
        window,
        maxServers: 5,
      }),
    [mcpServers, traces, micropayments, historicalSamples, window],
  );

  const serversById = useMemo(() => {
    const map = new Map<string, LatencySeriesDescriptor>();
    for (const s of result.servers) {
      map.set(s.serverId, s);
    }
    return map;
  }, [result.servers]);

  const visibleServers = useMemo(
    () => result.servers.filter((s) => !hiddenServerIds[s.serverId]),
    [result.servers, hiddenServerIds],
  );

  const hasHiddenServers = Object.values(hiddenServerIds).some(Boolean);

  const toggleServer = (serverId: string) => {
    setHiddenServerIds((prev) => {
      const currentlyHidden = Boolean(prev[serverId]);
      // Prevent hiding the last visible line so chart is never unintentionally blank
      if (!currentlyHidden && visibleServers.length <= 1) {
        return prev;
      }
      return { ...prev, [serverId]: !currentlyHidden };
    });
  };

  const bottleneckStatusLabel =
    result.bottleneckServer?.status === 'bottleneck'
      ? 'Bottleneck detected'
      : result.bottleneckServer?.status === 'elevated'
        ? 'Elevated latency'
        : 'Nominal';

  const bottleneckToneClass =
    result.bottleneckServer?.status === 'bottleneck'
      ? 'text-red-700'
      : result.bottleneckServer?.status === 'elevated'
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <section
      aria-label="Protocol Latency"
      data-testid="protocol-latency-card"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Protocol Latency</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Average MCP server response time over time to identify protocol bottlenecks
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Protocol latency timeframe"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0"
        >
          {(
            [
              { id: '24h', label: 'Last 24h' },
              { id: '7d', label: 'Last 7d' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={window === tab.id}
              data-testid={`latency-window-${tab.id}`}
              onClick={() => setWindow(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                window === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {result.buckets.length === 0 || result.servers.length === 0 ? (
        <div
          className="px-6 py-10 text-center text-xs text-slate-500"
          data-testid="protocol-latency-empty"
        >
          No MCP protocol latency telemetry recorded for this window yet.
        </div>
      ) : (
        <>
          {/* 3-Column Bottleneck Telemetry Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">Fleet Avg Response Time</p>
              <p
                className="mt-1 text-lg font-mono font-semibold text-slate-900 tabular-nums"
                data-testid="latency-metric-fleet-avg"
              >
                {result.fleetAvgLatencyMs !== null ? `${result.fleetAvgLatencyMs}ms` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {result.servers.length} MCP servers · {result.totalSamples} samples
              </p>
            </div>

            <div className="px-5 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500">Slowest Gateway (Peak)</p>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${bottleneckToneClass}`}
                  data-testid="latency-metric-bottleneck-status"
                >
                  {result.bottleneckServer?.status !== 'nominal' && (
                    <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  {bottleneckStatusLabel}
                </span>
              </div>
              <p
                className="mt-1 text-lg font-mono font-semibold text-slate-900 tabular-nums truncate"
                data-testid="latency-metric-bottleneck"
              >
                {result.bottleneckServer ? `${result.bottleneckServer.peakLatencyMs}ms` : '—'}
                {result.bottleneckServer && (
                  <span className="ml-2 text-xs font-normal text-slate-600">
                    {result.bottleneckServer.slug}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {result.bottleneckServer
                  ? `${result.bottleneckServer.avgLatencyMs}ms avg across ${window}`
                  : 'No telemetry'}
              </p>
            </div>

            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">Fastest Gateway (Avg)</p>
              <p
                className="mt-1 text-lg font-mono font-semibold text-slate-900 tabular-nums truncate"
                data-testid="latency-metric-fastest"
              >
                {result.fastestServer ? `${result.fastestServer.avgLatencyMs}ms` : '—'}
                {result.fastestServer && (
                  <span className="ml-2 text-xs font-normal text-slate-600">
                    {result.fastestServer.slug}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {result.fastestServer
                  ? `Peak ${result.fastestServer.peakLatencyMs}ms · Nominal`
                  : 'No telemetry'}
              </p>
            </div>
          </div>

          {/* Interactive MCP Server Series Filter Controls */}
          <div className="px-5 pt-4 pb-2 flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Toggle MCP server latency lines"
            >
              {result.servers.map((srv) => {
                const active = !hiddenServerIds[srv.serverId];
                return (
                  <button
                    key={srv.serverId}
                    type="button"
                    aria-pressed={active}
                    data-testid={`latency-server-toggle-${srv.serverId}`}
                    onClick={() => toggleServer(srv.serverId)}
                    className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      active
                        ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                        : 'bg-slate-50 border-slate-200/70 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <span
                      className="w-2.5 h-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: active ? srv.color : '#cbd5e1',
                      }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[11px]">{srv.slug}</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {srv.avgLatencyMs}ms
                    </span>
                  </button>
                );
              })}
            </div>

            {hasHiddenServers && (
              <button
                type="button"
                onClick={() => setHiddenServerIds({})}
                data-testid="latency-reset-servers"
                className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
              >
                Show all servers
              </button>
            )}
          </div>

          {/* Recharts Multi-Series Line Chart */}
          <div className="px-4 pb-5 pt-2" data-testid="protocol-latency-chart">
            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={result.chartData}
                  margin={{ top: 12, right: 20, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'ui-monospace, monospace' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    dy={6}
                  />
                  <YAxis
                    domain={[
                      0,
                      Math.ceil(
                        Math.max(result.maxLatencyMs * 1.15, result.thresholdMs * 1.1) / 50,
                      ) * 50,
                    ]}
                    tickFormatter={(val: number) => `${val}ms`}
                    tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'ui-monospace, monospace' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    content={
                      <ProtocolLatencyTooltip serversById={serversById} window={window} />
                    }
                  />
                  <ReferenceLine
                    y={result.thresholdMs}
                    stroke={result.thresholdMs >= 500 ? '#dc2626' : '#d97706'}
                    strokeDasharray="4 4"
                    label={{
                      value:
                        result.thresholdMs >= 500
                          ? '500ms bottleneck threshold'
                          : '250ms SLA target',
                      position: 'insideTopLeft',
                      fill: result.thresholdMs >= 500 ? '#b91c1c' : '#b45309',
                      fontSize: 10,
                      fontFamily: 'ui-monospace, monospace',
                    }}
                  />
                  {visibleServers.map((srv) => (
                    <Line
                      key={srv.serverId}
                      type="monotone"
                      dataKey={srv.serverId}
                      name={srv.slug}
                      stroke={srv.color}
                      strokeWidth={srv.status === 'bottleneck' ? 2.5 : 2}
                      dot={{ r: 3, strokeWidth: 1.5, fill: '#ffffff' }}
                      activeDot={{ r: 5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
