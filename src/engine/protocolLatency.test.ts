import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEED_MCP_LATENCY_SAMPLES,
  SEED_MCP_SERVERS,
  SEED_MICROPAYMENTS,
  SEED_TRACES,
} from '../data/seedData';
import type { ProtocolTraceEvent } from '../types/marketplace';
import { buildProtocolLatencySeries, type McpLatencySample } from './protocolLatency';

test('buildProtocolLatencySeries resolves server id/slug aliases, excludes non-MCP targets, and flags bottlenecks', () => {
  const referenceDate = new Date('2026-11-22T22:30:00Z');

  const traces: ProtocolTraceEvent[] = [
    {
      id: 't-1',
      taskId: 'dsp-1',
      timestamp: '2026-11-22T21:15:00Z',
      protocol: 'MCP',
      direction: 'outbound',
      method: 'tools/call',
      source: 'Covenant MSA Redliner',
      target: 'mcp-postgres-ro', // matches by server.id
      statusCode: 'OK',
      durationMs: 600,
      payload: {},
    },
    {
      id: 't-2',
      taskId: 'dsp-1',
      timestamp: '2026-11-22T21:45:00Z',
      protocol: 'MCP',
      direction: 'outbound',
      method: 'tools/call',
      source: 'Covenant MSA Redliner',
      target: 'mcp-postgres-readonly', // matches same server by server.slug
      statusCode: 'OK',
      durationMs: 400,
      payload: {},
    },
    {
      id: 't-3',
      taskId: 'dsp-2',
      timestamp: '2026-11-22T22:05:00Z',
      protocol: 'MCP',
      direction: 'outbound',
      method: 'tools/call',
      source: 'Harborline Customs Broker',
      target: 'mcp-customs-edi',
      statusCode: 'OK',
      durationMs: 120,
      payload: {},
    },
    {
      id: 't-non-mcp',
      taskId: 'dsp-2',
      timestamp: '2026-11-22T22:10:00Z',
      protocol: 'A2A',
      direction: 'outbound',
      method: 'tasks/send',
      source: 'relay-orchestrator',
      target: 'LedgerHawk Cloud FinOps', // agent, not MCP server -> ignored
      statusCode: 'OK',
      durationMs: 999,
      payload: {},
    },
  ];

  const result = buildProtocolLatencySeries(SEED_MCP_SERVERS, traces, [], [], {
    window: '24h',
    referenceDate,
  });

  assert.equal(result.buckets.length, 6);
  assert.equal(result.servers.length, 2);
  assert.equal(result.totalSamples, 3);

  // Bottleneck server is mcp-postgres-ro with avg (600 + 400)/2 = 500ms, peak 600ms
  assert.equal(result.bottleneckServer?.serverId, 'mcp-postgres-ro');
  assert.equal(result.bottleneckServer?.avgLatencyMs, 500);
  assert.equal(result.bottleneckServer?.peakLatencyMs, 600);
  assert.equal(result.bottleneckServer?.status, 'bottleneck');

  // Fastest server is mcp-customs-edi with 120ms avg
  assert.equal(result.fastestServer?.serverId, 'mcp-customs-edi');
  assert.equal(result.fastestServer?.avgLatencyMs, 120);
  assert.equal(result.fastestServer?.status, 'nominal');
});

test('buildProtocolLatencySeries builds 7d daily series and handles full seed + empty datasets cleanly', () => {
  const referenceDate = new Date('2026-11-22T22:30:00Z');
  const samples: McpLatencySample[] = [
    { serverId: 'mcp-sec-edgar', timestamp: '2026-11-18T12:00:00Z', latencyMs: 70, source: 'probe' },
    { serverId: 'mcp-sec-edgar', timestamp: '2026-11-18T16:00:00Z', latencyMs: 90, source: 'probe' },
    { serverId: 'mcp-sec-edgar', timestamp: '2026-11-22T12:00:00Z', latencyMs: 110, source: 'probe' },
  ];

  const sevenDay = buildProtocolLatencySeries(SEED_MCP_SERVERS, [], [], samples, {
    window: '7d',
    referenceDate,
  });

  assert.equal(sevenDay.buckets.length, 7);
  const nov18 = sevenDay.buckets.find((b) => b.bucketKey === '2026-11-18');
  assert.ok(nov18);
  assert.equal(nov18.values['mcp-sec-edgar'], 80); // avg of 70 and 90

  // Full seed telemetry reconciles cleanly for both 24h and 7d without NaN
  const seed24h = buildProtocolLatencySeries(
    SEED_MCP_SERVERS,
    SEED_TRACES,
    SEED_MICROPAYMENTS,
    SEED_MCP_LATENCY_SAMPLES,
    { window: '24h' },
  );
  assert.equal(seed24h.buckets.length, 6);
  assert.ok(seed24h.servers.length >= 4);
  assert.ok(seed24h.fleetAvgLatencyMs !== null && Number.isFinite(seed24h.fleetAvgLatencyMs));
  assert.equal(seed24h.bottleneckServer?.serverId, 'mcp-postgres-ro');

  const seed7d = buildProtocolLatencySeries(
    SEED_MCP_SERVERS,
    SEED_TRACES,
    SEED_MICROPAYMENTS,
    SEED_MCP_LATENCY_SAMPLES,
    { window: '7d' },
  );
  assert.equal(seed7d.buckets.length, 7);
  assert.ok(seed7d.totalSamples > 20);

  // Empty inputs produce safe empty result
  const empty = buildProtocolLatencySeries(SEED_MCP_SERVERS, [], [], [], { window: '24h' });
  assert.equal(empty.buckets.length, 0);
  assert.equal(empty.servers.length, 0);
  assert.equal(empty.fleetAvgLatencyMs, null);
  assert.equal(empty.bottleneckServer, null);
});
