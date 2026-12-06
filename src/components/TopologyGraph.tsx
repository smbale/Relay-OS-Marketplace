import type { AgentListing, DispatchTask, McpServer } from '../types/marketplace';

interface TopologyGraphProps {
  task: DispatchTask;
  agents: AgentListing[];
  mcpServers: McpServer[];
  onInspectAgent?: (agentId: string) => void;
  onInspectMcp?: (serverId: string) => void;
}

export function TopologyGraph({
  task,
  agents,
  mcpServers,
  onInspectAgent,
  onInspectMcp,
}: TopologyGraphProps) {
  const primaryAgent = agents.find((a) => a.id === task.primaryAgentId);
  const delegatedAgents = task.delegatedAgentIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is AgentListing => Boolean(a));
  const boundServers = task.mcpServerIds
    .map((id) => mcpServers.find((s) => s.id === id))
    .filter((s): s is McpServer => Boolean(s));

  const agentNodes = primaryAgent ? [primaryAgent, ...delegatedAgents] : delegatedAgents;
  const maxRows = Math.max(agentNodes.length, boundServers.length, 1);
  const svgHeight = Math.max(176, maxRows * 68 + 44);
  const centerY = svgHeight / 2;

  const getY = (index: number, count: number) => {
    if (count <= 1) return centerY;
    const span = (count - 1) * 64;
    return centerY - span / 2 + index * 64;
  };

  const isActive = task.state === 'working' || task.state === 'input-required';
  const strokePrimary =
    task.state === 'canceled'
      ? '#94a3b8'
      : task.state === 'input-required'
        ? '#b45309'
        : '#1d4ed8';

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-medium text-slate-700">
          Multi-Agent Orchestration Topology
        </span>
        <span className="text-xs font-mono text-slate-500">
          A2A JSON-RPC 2.0 · MCP Tools
        </span>
      </div>

      <svg
        viewBox={`0 0 560 ${svgHeight}`}
        className="w-full h-auto block"
        role="img"
        aria-label={`Orchestration topology for ${task.title}`}
      >
        {/* Edges: Orchestrator -> Primary Agent */}
        {agentNodes.length > 0 && (
          <g>
            <path
              d={`M 136 ${centerY} C 168 ${centerY}, 172 ${getY(0, agentNodes.length)}, 204 ${getY(0, agentNodes.length)}`}
              fill="none"
              stroke={strokePrimary}
              strokeWidth={isActive ? 2 : 1.5}
            />
            <text
              x="170"
              y={Math.min(centerY, getY(0, agentNodes.length)) - 6}
              textAnchor="middle"
              className="fill-slate-500 font-mono"
              fontSize="9"
            >
              A2A
            </text>
          </g>
        )}

        {/* Edges: Primary Agent -> Delegated Sub-Agents */}
        {agentNodes.slice(1).map((sub, idx) => {
          const y1 = getY(0, agentNodes.length);
          const y2 = getY(idx + 1, agentNodes.length);
          return (
            <g key={`deleg-${sub.id}`}>
              <path
                d={`M 276 ${y1 + 20} C 276 ${(y1 + y2) / 2}, 276 ${(y1 + y2) / 2}, 276 ${y2 - 20}`}
                fill="none"
                stroke="#64748b"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
            </g>
          );
        })}

        {/* Edges: Primary Agent -> Bound MCP Servers */}
        {agentNodes.length > 0 &&
          boundServers.map((srv, idx) => {
            const yStart = getY(0, agentNodes.length);
            const yEnd = getY(idx, boundServers.length);
            return (
              <g key={`mcp-edge-${srv.id}`}>
                <path
                  d={`M 352 ${yStart} C 382 ${yStart}, 386 ${yEnd}, 414 ${yEnd}`}
                  fill="none"
                  stroke={srv.status === 'disconnected' ? '#dc2626' : '#475569'}
                  strokeWidth="1.5"
                />
                {idx === 0 && (
                  <text
                    x="383"
                    y={Math.min(yStart, yEnd) - 6}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono"
                    fontSize="9"
                  >
                    MCP
                  </text>
                )}
              </g>
            );
          })}

        {/* Root Node: Relay Orchestrator */}
        <g transform={`translate(12, ${centerY - 22})`}>
          <rect
            width="124"
            height="44"
            rx="6"
            fill="#0f172a"
            stroke="#0f172a"
            strokeWidth="1"
          />
          <text x="10" y="18" className="fill-white font-semibold" fontSize="11">
            Relay Dispatch
          </text>
          <text x="10" y="33" className="fill-slate-300 font-mono" fontSize="9">
            Root Orchestrator
          </text>
        </g>

        {/* Center Nodes: Primary + Delegated AI Agents */}
        {agentNodes.map((agt, idx) => {
          const y = getY(idx, agentNodes.length);
          const isPrimary = idx === 0;
          return (
            <g
              key={agt.id}
              transform={`translate(204, ${y - 22})`}
              onClick={() => onInspectAgent?.(agt.id)}
              className="cursor-pointer"
            >
              <rect
                width="148"
                height="44"
                rx="6"
                fill="#ffffff"
                stroke={isPrimary ? strokePrimary : '#cbd5e1'}
                strokeWidth={isPrimary ? 1.5 : 1}
              />
              <text x="10" y="18" className="fill-slate-900 font-semibold" fontSize="10.5">
                {truncateText(agt.name, 20)}
              </text>
              <text x="10" y="33" className="fill-slate-500 font-mono" fontSize="9">
                {isPrimary ? 'Primary A2A Agent' : 'Delegated Sub-Agent'}
              </text>
            </g>
          );
        })}

        {/* Right Nodes: MCP Servers */}
        {boundServers.map((srv, idx) => {
          const y = getY(idx, boundServers.length);
          return (
            <g
              key={srv.id}
              transform={`translate(414, ${y - 22})`}
              onClick={() => onInspectMcp?.(srv.id)}
              className="cursor-pointer"
            >
              <rect
                width="134"
                height="44"
                rx="6"
                fill="#ffffff"
                stroke={srv.status === 'disconnected' ? '#dc2626' : '#cbd5e1'}
                strokeWidth="1"
              />
              <text x="10" y="18" className="fill-slate-900 font-medium font-mono" fontSize="9.5">
                {truncateText(srv.slug, 19)}
              </text>
              <text x="10" y="33" className="fill-slate-500" fontSize="9">
                {srv.transport} · {srv.latencyMs}ms
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}
