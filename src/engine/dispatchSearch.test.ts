import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_AGENTS, SEED_TASKS, SEED_TRACES } from '../data/seedData';
import { DEFAULT_ALERT_THRESHOLDS, summarizeDispatchAlerts } from './dispatchAlerts';
import { filterDispatchTasks } from './dispatchSearch';

test('filterDispatchTasks matches tasks by title and primary agent name case-insensitively', () => {
  const alertSummary = summarizeDispatchAlerts(
    SEED_TASKS,
    SEED_AGENTS,
    SEED_TRACES,
    DEFAULT_ALERT_THRESHOLDS,
  );

  // Filter by task title substring
  const byTitle = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    'rotterdam',
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.equal(byTitle.length, 1);
  assert.equal(byTitle[0].id, 'dsp-9039');

  // Filter by primary agent name
  const byAgent = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    'LedgerHawk',
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.ok(byAgent.length > 0);
  assert.ok(
    byAgent.every((t) => t.primaryAgentName.toLowerCase().includes('ledgerhawk')),
  );

  // Filter matching title, primary agent, and delegated sub-agent names
  const byDelegatedOrPrimary = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    'soc2',
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.ok(byDelegatedOrPrimary.length >= 2);
  assert.ok(
    byDelegatedOrPrimary.every((t) => {
      const delegatedMatch = t.delegatedAgentIds.some((id) =>
        SEED_AGENTS.find((a) => a.id === id)?.name.toLowerCase().includes('soc2'),
      );
      return (
        t.title.toLowerCase().includes('soc2') ||
        t.primaryAgentName.toLowerCase().includes('soc2') ||
        delegatedMatch
      );
    }),
  );
});

test('filterDispatchTasks supports multi-word queries, combines with state tabs, and handles empty/no-match queries', () => {
  const alertSummary = summarizeDispatchAlerts(
    SEED_TASKS,
    SEED_AGENTS,
    SEED_TRACES,
    DEFAULT_ALERT_THRESHOLDS,
  );

  // Blank/whitespace query returns full unfiltered set for 'all'
  const allTasks = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    '   ',
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.equal(allTasks.length, SEED_TASKS.length);

  // Multi-word query across title + agent name
  const firstTask = SEED_TASKS[0];
  const titleWord = firstTask.title.split(/\s+/)[0];
  const agentWord = firstTask.primaryAgentName.split(/\s+/)[0];
  const multiWord = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    `  ${titleWord}   ${agentWord}  `,
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.ok(multiWord.some((t) => t.id === firstTask.id));

  // Combined search + state filter
  const completedOnly = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    firstTask.primaryAgentName,
    'completed',
    alertSummary.alertsByTaskId,
  );
  assert.ok(
    completedOnly.every(
      (t) => t.state === 'completed' || t.state === 'canceled' || t.state === 'failed',
    ),
  );

  // Non-matching query returns empty array
  const noMatches = filterDispatchTasks(
    SEED_TASKS,
    SEED_AGENTS,
    'nonexistent-deployment-xyz-999',
    'all',
    alertSummary.alertsByTaskId,
  );
  assert.equal(noMatches.length, 0);
});
