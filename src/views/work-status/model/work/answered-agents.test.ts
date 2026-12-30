import { expect, it } from 'vitest';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { WorkRow } from '@/widgets/work-monitor';

import { answeredAgentsOf } from './answered-agents';

const [agent] = startedTask.terminals;
const row = { kind: 'task', key: startedTask.id, task: startedTask, session: null, here: [] } as WorkRow;
const heard = (stands: AgentStanding['stands']) => ({ [agent!.id]: { task: startedTask.id, terminal: agent!.id, hears: 'yes', stands, turnEndedAt: null } as AgentStanding });

it('knows an answer it heard without the session list, and takes no work or silence for one', () => {
  expect(answeredAgentsOf([row], heard('answered'))).toEqual([agent!.id]);
  for (const stands of ['works', 'no-turn', 'failed', 'ended'] as const) expect(answeredAgentsOf([row], heard(stands))).toEqual([]);
  expect(answeredAgentsOf([row], {})).toEqual([]);
});
