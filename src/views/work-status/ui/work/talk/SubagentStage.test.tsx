import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { AgentTalk } from './use-agent-talk';
import type { SubagentRow } from '../../../model/work/subagents';

const now = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('./use-subagents', () => ({ useSubagents: () => ({ rows: now.rows, isTurnOpen: false }) }));
vi.mock('./SubagentRecord', () => ({ default: () => <p>the record</p> }));

import { SubagentStage } from './SubagentStage';

const ROW = { id: 'one', does: 'works' } as unknown as SubagentRow;
let told: object | null = null;
const listeners = new Set<() => void>();
const talk = { subscribe: (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); }, read: () => ({ talk: told, isUnread: false }) };
const agentTalk = { offer: 'both', place: 'terminal', choose: () => undefined, of: { task: 't', terminal: 'a' }, talk } as unknown as AgentTalk;
const onClose = vi.fn();
const stage = () => <SubagentStage subagent="one" agentTalk={agentTalk} now={{ running: null, readAtMs: null } as never} folder="/shop" nowMs={0} onClose={onClose} />;

afterEach(() => {
  cleanup();
  onClose.mockClear();
  told = null;
  now.rows = [];
});

it('closes once the conversation is told and its subagent is not in it, so the terminal under it is free', () => {
  const { container } = render(stage());
  expect(onClose, 'nothing is told yet').not.toHaveBeenCalled();
  told = { hears: 'yes', stands: 'working', lines: [], earlier: 0 };
  act(() => listeners.forEach((listener) => listener()));
  expect(container).toBeEmptyDOMElement();
  expect(onClose).toHaveBeenCalled();
});

it('stays while what was read has left the list', async () => {
  told = { hears: 'yes', stands: 'working', lines: [], earlier: 0 };
  now.rows = [ROW];
  const { rerender, findByText } = render(stage());
  await findByText('the record');
  now.rows = [];
  rerender(stage());
  await findByText('the record');
  expect(onClose).not.toHaveBeenCalled();
});
