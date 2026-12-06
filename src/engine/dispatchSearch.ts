import type { AgentListing, DispatchTask } from '../types/marketplace';
import type { TaskThresholdAlert } from './dispatchAlerts';

export type DispatchStateFilter = 'all' | 'active' | 'approval' | 'alerts' | 'completed';

/**
 * Filters dispatch tasks by status/alert tab and case-insensitive search query
 * matching task title, primary agent name, delegated sub-agent names, or task ID.
 */
export function filterDispatchTasks(
  tasks: DispatchTask[],
  agents: AgentListing[],
  searchQuery: string,
  stateFilter: DispatchStateFilter,
  alertsByTaskId: Record<string, TaskThresholdAlert>,
): DispatchTask[] {
  const tokens = searchQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const agentNameById = new Map<string, string>();
  for (const agent of agents) {
    agentNameById.set(agent.id, agent.name.toLowerCase());
  }

  return tasks.filter((task) => {
    if (stateFilter === 'active') {
      if (task.state !== 'submitted' && task.state !== 'matched' && task.state !== 'working') {
        return false;
      }
    } else if (stateFilter === 'approval') {
      if (task.state !== 'input-required') {
        return false;
      }
    } else if (stateFilter === 'alerts') {
      if (!alertsByTaskId[task.id]?.triggered) {
        return false;
      }
    } else if (stateFilter === 'completed') {
      if (task.state !== 'completed' && task.state !== 'canceled' && task.state !== 'failed') {
        return false;
      }
    }

    if (tokens.length === 0) {
      return true;
    }

    const delegatedNames = task.delegatedAgentIds
      .map((id) => agentNameById.get(id) ?? '')
      .filter(Boolean)
      .join(' ');

    const haystack = `${task.title} ${task.primaryAgentName} ${delegatedNames} ${task.id}`.toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}
