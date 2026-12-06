import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { DispatchTask, ProtocolTraceEvent } from '../types/marketplace';

interface ProtocolTraceViewProps {
  traces: ProtocolTraceEvent[];
  tasks: DispatchTask[];
  initialTaskFilter: string;
  onChangeTaskFilter: (taskId: string) => void;
}

export function ProtocolTraceView({
  traces,
  tasks,
  initialTaskFilter,
  onChangeTaskFilter,
}: ProtocolTraceViewProps) {
  const [protocolFilter, setProtocolFilter] = useState<'ALL' | 'A2A' | 'MCP' | 'MPP' | 'x402'>(
    'ALL',
  );
  const [search, setSearch] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const filteredTraces = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...traces]
      .reverse()
      .filter((ev) => {
        if (protocolFilter !== 'ALL' && ev.protocol !== protocolFilter) return false;
        if (initialTaskFilter !== 'all' && ev.taskId !== initialTaskFilter) return false;
        if (!q) return true;
        return (
          ev.method.toLowerCase().includes(q) ||
          ev.source.toLowerCase().includes(q) ||
          ev.target.toLowerCase().includes(q) ||
          ev.taskId.toLowerCase().includes(q)
        );
      });
  }, [traces, protocolFilter, initialTaskFilter, search]);

  const selectedEvent =
    filteredTraces.find((e) => e.id === selectedEventId) ?? filteredTraces[0] ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Wire Log Table */}
      <section
        aria-label="Protocol wire events"
        className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                A2A, MCP, MPP &amp; x402 Protocol Wire Trace
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect JSON-RPC 2.0 handshakes, MCP tool calls, and HTTP 402 pay-per-call challenges &amp; receipts
              </p>
            </div>

            <div
              role="group"
              aria-label="Filter trace by protocol"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto"
            >
              {(['ALL', 'A2A', 'MCP', 'MPP', 'x402'] as const).map((proto) => (
                <button
                  key={proto}
                  type="button"
                  onClick={() => setProtocolFilter(proto)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    protocolFilter === proto
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {proto === 'ALL' ? 'All' : proto}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter trace events by method or target"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by method, agent, or MCP server..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              aria-label="Filter trace by dispatch task"
              value={initialTaskFilter}
              onChange={(e) => onChangeTaskFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Dispatches ({traces.length} events)</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} — {t.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredTraces.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No protocol trace events match the active filters.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200" data-testid="trace-event-list">
            {filteredTraces.map((ev) => {
              const isSelected = selectedEvent?.id === ev.id;
              return (
                <li key={ev.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedEventId(ev.id)}
                    className={`w-full text-left px-5 py-3.5 transition-colors block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`font-mono font-semibold shrink-0 ${
                            ev.protocol === 'A2A'
                              ? 'text-blue-700'
                              : ev.protocol === 'MPP'
                                ? 'text-indigo-700'
                                : ev.protocol === 'x402'
                                  ? 'text-emerald-700'
                                  : 'text-slate-800'
                          }`}
                        >
                          {ev.protocol}
                        </span>
                        <span className="font-mono text-slate-900 truncate">{ev.method}</span>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-medium shrink-0 ${
                          ev.statusCode === 'OK'
                            ? 'text-emerald-700'
                            : ev.statusCode === 'ACTION_REQUIRED' ||
                                ev.statusCode === 'PAYMENT_REQUIRED'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {ev.statusCode} · {ev.durationMs}ms
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <span>{ev.source}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="text-slate-700">{ev.target}</span>
                      </span>
                      <span className="font-mono tabular-nums shrink-0">{ev.taskId}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Right: JSON-RPC Payload Inspector */}
      <section
        aria-label="JSON-RPC payload inspector"
        className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        {!selectedEvent ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Select a wire event to inspect its JSON-RPC 2.0 envelope.
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="pb-4 border-b border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                <span>
                  {selectedEvent.protocol} · {selectedEvent.direction}
                </span>
                <span className="tabular-nums">{selectedEvent.durationMs}ms</span>
              </div>
              <h3 className="mt-1 text-sm font-mono font-semibold text-slate-900">
                {selectedEvent.method}
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                {selectedEvent.source} → {selectedEvent.target} ({selectedEvent.taskId})
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-2">
                {selectedEvent.protocol === 'MPP' || selectedEvent.protocol === 'x402'
                  ? 'HTTP 402 Payment Frame Payload'
                  : 'JSON-RPC 2.0 Frame Payload'}
              </h4>
              <pre
                className="bg-slate-950 text-slate-100 p-4 rounded-md text-xs font-mono overflow-x-auto leading-relaxed"
                data-testid="trace-payload-json"
              >
                {JSON.stringify(selectedEvent.payload, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
