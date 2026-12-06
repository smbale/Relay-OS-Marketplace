import type {
  McpServer,
  MicropaymentReceipt,
  ProtocolTraceEvent,
} from '../types/marketplace';

export type LatencyWindow = '24h' | '7d';

export interface McpLatencySample {
  serverId: string;
  timestamp: string;
  latencyMs: number;
  source: 'trace' | 'micropayment' | 'probe';
}

export interface LatencySeriesDescriptor {
  serverId: string;
  slug: string;
  name: string;
  color: string;
  avgLatencyMs: number;
  peakLatencyMs: number;
  sampleCount: number;
  status: 'bottleneck' | 'elevated' | 'nominal';
}

export interface LatencyTimeBucket {
  bucketKey: string;
  label: string;
  timestampMs: number;
  sampleCount: number;
  /** Keyed by canonical serverId -> average latency in ms for this bucket */
  values: Record<string, number | null>;
  /** Flat chart row compatible with Recharts dataKey={serverId} */
  chartRow: Record<string, string | number | null>;
}

export interface ProtocolLatencyResult {
  window: LatencyWindow;
  anchorDateIso: string | null;
  buckets: LatencyTimeBucket[];
  chartData: Array<Record<string, string | number | null>>;
  servers: LatencySeriesDescriptor[];
  fleetAvgLatencyMs: number | null;
  totalSamples: number;
  maxLatencyMs: number;
  bottleneckServer: LatencySeriesDescriptor | null;
  fastestServer: LatencySeriesDescriptor | null;
  thresholdMs: number;
}

export interface BuildProtocolLatencyOptions {
  window?: LatencyWindow;
  referenceDate?: Date;
  maxServers?: number;
  bottleneckThresholdMs?: number;
  elevatedThresholdMs?: number;
}

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export const SERVER_STROKE_PALETTE = [
  '#dc2626', // crimson (highest peak / bottleneck stands out cleanly)
  '#2563eb', // enterprise cobalt blue
  '#0d9488', // deep teal
  '#d97706', // amber
  '#0f172a', // dark slate
  '#7c3aed', // violet
  '#475569', // cool slate
] as const;

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function formatUtcDayLabel(ms: number): string {
  const dt = new Date(ms);
  return `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

function formatUtcHourLabel(ms: number): string {
  const dt = new Date(ms);
  return `${String(dt.getUTCHours()).padStart(2, '0')}:00`;
}

function classifyServerLatency(
  peakMs: number,
  avgMs: number,
  bottleneckThresholdMs: number,
  elevatedThresholdMs: number,
): 'bottleneck' | 'elevated' | 'nominal' {
  if (peakMs >= bottleneckThresholdMs || avgMs >= bottleneckThresholdMs) {
    return 'bottleneck';
  }
  if (peakMs >= elevatedThresholdMs || avgMs >= elevatedThresholdMs) {
    return 'elevated';
  }
  return 'nominal';
}

/**
 * Builds a deterministic, chronological Recharts-ready multi-server latency time series
 * from live protocol traces, pay-per-call micropayment receipts, and historical probe samples.
 */
export function buildProtocolLatencySeries(
  mcpServers: McpServer[],
  traces: ProtocolTraceEvent[],
  micropayments: MicropaymentReceipt[] = [],
  historicalSamples: McpLatencySample[] = [],
  options: BuildProtocolLatencyOptions = {},
): ProtocolLatencyResult {
  const window: LatencyWindow = options.window ?? '24h';
  const maxServers = Math.max(1, options.maxServers ?? 5);
  const bottleneckThresholdMs = options.bottleneckThresholdMs ?? 300;
  const elevatedThresholdMs = options.elevatedThresholdMs ?? 150;

  // Build alias map so both server.id ('mcp-postgres-ro') and server.slug ('mcp-postgres-readonly') resolve cleanly
  const aliasToServer = new Map<string, McpServer>();
  for (const server of mcpServers) {
    aliasToServer.set(server.id.toLowerCase(), server);
    aliasToServer.set(server.slug.toLowerCase(), server);
    aliasToServer.set(server.name.toLowerCase(), server);
  }

  const resolveServer = (identifier: string): McpServer | null => {
    const key = identifier.trim().toLowerCase();
    if (!key) return null;
    return aliasToServer.get(key) ?? null;
  };

  interface ResolvedObservation {
    server: McpServer;
    timestampMs: number;
    latencyMs: number;
  }

  const observations: ResolvedObservation[] = [];
  const dedupeKeys = new Set<string>();

  const addObservation = (server: McpServer | null, timestampIso: string, latencyMs: number) => {
    if (!server) return;
    if (!Number.isFinite(latencyMs) || latencyMs <= 0) return;
    const ts = Date.parse(timestampIso);
    if (!Number.isFinite(ts)) return;
    const key = `${server.id}|${Math.floor(ts / 1000)}|${Math.round(latencyMs)}`;
    if (dedupeKeys.has(key)) return;
    dedupeKeys.add(key);
    observations.push({
      server,
      timestampMs: ts,
      latencyMs: Math.round(latencyMs),
    });
  };

  // 1. Live protocol traces targeting an MCP server
  for (const ev of traces) {
    const matchedTarget = resolveServer(ev.target);
    if (matchedTarget) {
      addObservation(matchedTarget, ev.timestamp, ev.durationMs);
      continue;
    }
    // Include MCP-originated challenge events only when explicitly MCP protocol
    if (ev.protocol === 'MCP') {
      const matchedSource = resolveServer(ev.source);
      if (matchedSource) {
        addObservation(matchedSource, ev.timestamp, ev.durationMs);
      }
    }
  }

  // 2. Pay-per-call micropayment receipts
  for (const receipt of micropayments) {
    const matched = resolveServer(receipt.mcpServerId) ?? resolveServer(receipt.mcpServerSlug);
    addObservation(matched, receipt.timestamp, receipt.latencyMs);
  }

  // 3. Historical telemetry probe samples
  for (const sample of historicalSamples) {
    const matched = resolveServer(sample.serverId);
    addObservation(matched, sample.timestamp, sample.latencyMs);
  }

  if (observations.length === 0) {
    return {
      window,
      anchorDateIso: options.referenceDate ? options.referenceDate.toISOString() : null,
      buckets: [],
      chartData: [],
      servers: [],
      fleetAvgLatencyMs: null,
      totalSamples: 0,
      maxLatencyMs: 0,
      bottleneckServer: null,
      fastestServer: null,
      thresholdMs: 250,
    };
  }

  const maxObsMs = observations.reduce(
    (max, item) => (item.timestampMs > max ? item.timestampMs : max),
    Number.NEGATIVE_INFINITY,
  );
  const anchorMs = options.referenceDate ? options.referenceDate.getTime() : maxObsMs;

  // Build chronological buckets
  const bucketDefs: Array<{ key: string; label: string; startMs: number; endMs: number }> = [];

  if (window === '24h') {
    // 6 four-hour buckets ending at the anchor hour (inclusive)
    const anchorHourEndMs = Math.floor(anchorMs / MS_PER_HOUR) * MS_PER_HOUR + MS_PER_HOUR;
    const bucketSpanMs = 4 * MS_PER_HOUR;
    const bucketCount = 6;
    const seriesStartMs = anchorHourEndMs - bucketCount * bucketSpanMs;

    for (let i = 0; i < bucketCount; i += 1) {
      const startMs = seriesStartMs + i * bucketSpanMs;
      const endMs = startMs + bucketSpanMs;
      const labelMs = endMs - MS_PER_HOUR; // display representative hour of slot
      bucketDefs.push({
        key: new Date(startMs).toISOString(),
        label: formatUtcHourLabel(labelMs),
        startMs,
        endMs,
      });
    }
  } else {
    // 7 daily UTC buckets ending on anchor UTC day
    const anchorDt = new Date(anchorMs);
    const anchorDayStartMs = Date.UTC(
      anchorDt.getUTCFullYear(),
      anchorDt.getUTCMonth(),
      anchorDt.getUTCDate(),
    );
    const bucketCount = 7;
    const seriesStartMs = anchorDayStartMs - (bucketCount - 1) * MS_PER_DAY;

    for (let i = 0; i < bucketCount; i += 1) {
      const startMs = seriesStartMs + i * MS_PER_DAY;
      const endMs = startMs + MS_PER_DAY;
      bucketDefs.push({
        key: new Date(startMs).toISOString().slice(0, 10),
        label: formatUtcDayLabel(startMs),
        startMs,
        endMs,
      });
    }
  }

  const rangeStartMs = bucketDefs[0].startMs;
  const rangeEndMs = bucketDefs[bucketDefs.length - 1].endMs;

  const scopedObservations = observations.filter(
    (obs) => obs.timestampMs >= rangeStartMs && obs.timestampMs <= rangeEndMs,
  );

  if (scopedObservations.length === 0) {
    return {
      window,
      anchorDateIso: new Date(anchorMs).toISOString(),
      buckets: [],
      chartData: [],
      servers: [],
      fleetAvgLatencyMs: null,
      totalSamples: 0,
      maxLatencyMs: 0,
      bottleneckServer: null,
      fastestServer: null,
      thresholdMs: 250,
    };
  }

  // Compute per-server stats in the active window so we rank bottlenecks consistently
  const serverStats = new Map<
    string,
    { server: McpServer; sumMs: number; peakMs: number; count: number }
  >();

  for (const obs of scopedObservations) {
    const existing = serverStats.get(obs.server.id);
    if (existing) {
      existing.sumMs += obs.latencyMs;
      existing.peakMs = Math.max(existing.peakMs, obs.latencyMs);
      existing.count += 1;
    } else {
      serverStats.set(obs.server.id, {
        server: obs.server,
        sumMs: obs.latencyMs,
        peakMs: obs.latencyMs,
        count: 1,
      });
    }
  }

  // Sort descending by peak latency (tie-break avg latency, then serverId) so worst bottlenecks are prioritized
  const rankedServers = Array.from(serverStats.values())
    .sort((a, b) => {
      if (b.peakMs !== a.peakMs) return b.peakMs - a.peakMs;
      const avgDiff = b.sumMs / b.count - a.sumMs / a.count;
      if (Math.abs(avgDiff) > 0.01) return avgDiff;
      return a.server.id.localeCompare(b.server.id);
    })
    .slice(0, maxServers);

  const selectedServerIds = new Set(rankedServers.map((s) => s.server.id));

  const servers: LatencySeriesDescriptor[] = rankedServers.map((entry, idx) => {
    const avgLatencyMs = Math.round(entry.sumMs / entry.count);
    const peakLatencyMs = Math.round(entry.peakMs);
    return {
      serverId: entry.server.id,
      slug: entry.server.slug,
      name: entry.server.name,
      color: SERVER_STROKE_PALETTE[idx % SERVER_STROKE_PALETTE.length],
      avgLatencyMs,
      peakLatencyMs,
      sampleCount: entry.count,
      status: classifyServerLatency(
        peakLatencyMs,
        avgLatencyMs,
        bottleneckThresholdMs,
        elevatedThresholdMs,
      ),
    };
  });

  // Bucket observations for selected servers
  let totalLatencySum = 0;
  let totalSamples = 0;
  let maxLatencyMs = 0;

  const buckets: LatencyTimeBucket[] = bucketDefs.map((def, idx) => {
    const isLast = idx === bucketDefs.length - 1;
    const bucketSums = new Map<string, { sum: number; count: number }>();
    let bucketSampleCount = 0;

    for (const obs of scopedObservations) {
      if (!selectedServerIds.has(obs.server.id)) continue;
      const inBucket = isLast
        ? obs.timestampMs >= def.startMs && obs.timestampMs <= def.endMs
        : obs.timestampMs >= def.startMs && obs.timestampMs < def.endMs;
      if (!inBucket) continue;

      bucketSampleCount += 1;
      totalSamples += 1;
      totalLatencySum += obs.latencyMs;

      const cur = bucketSums.get(obs.server.id);
      if (cur) {
        cur.sum += obs.latencyMs;
        cur.count += 1;
      } else {
        bucketSums.set(obs.server.id, { sum: obs.latencyMs, count: 1 });
      }
    }

    const values: Record<string, number | null> = {};
    const chartRow: Record<string, string | number | null> = {
      label: def.label,
      bucketKey: def.key,
    };

    for (const srv of servers) {
      const agg = bucketSums.get(srv.serverId);
      if (agg && agg.count > 0) {
        const avg = Math.round(agg.sum / agg.count);
        values[srv.serverId] = avg;
        chartRow[srv.serverId] = avg;
        if (avg > maxLatencyMs) maxLatencyMs = avg;
      } else {
        values[srv.serverId] = null;
        chartRow[srv.serverId] = null;
      }
    }

    return {
      bucketKey: def.key,
      label: def.label,
      timestampMs: def.startMs,
      sampleCount: bucketSampleCount,
      values,
      chartRow,
    };
  });

  const fleetAvgLatencyMs = totalSamples > 0 ? Math.round(totalLatencySum / totalSamples) : null;
  const bottleneckServer = servers[0] ?? null;
  const fastestServer =
    servers.length > 0
      ? [...servers].sort((a, b) => a.avgLatencyMs - b.avgLatencyMs)[0]
      : null;

  const thresholdMs = maxLatencyMs >= 450 ? 500 : 250;

  return {
    window,
    anchorDateIso: new Date(anchorMs).toISOString(),
    buckets,
    chartData: buckets.map((b) => b.chartRow),
    servers,
    fleetAvgLatencyMs,
    totalSamples,
    maxLatencyMs,
    bottleneckServer,
    fastestServer,
    thresholdMs,
  };
}
