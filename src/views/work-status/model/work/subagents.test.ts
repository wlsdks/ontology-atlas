import { describe, expect, it } from 'vitest';

import type { LineBody, OpenAsk, Step, TalkLine, TalkTurn } from '@/shared/contract/task-asks';
import type { RunningSubagent } from '@/shared/lib/work-status/signals/running-board';

import { recordOf } from '../talk/talk-rows';
import { createHeardSubagents, handedBy, linesThatHanded, subagentRows, type SubagentsNow } from './subagents';

const MINUTE = 60_000;
const at = (minute: number) => new Date(minute * MINUTE).toISOString();
const stepOf = (patch: Partial<Step>): Step => ({ tool: 'Bash', isAtlas: false, does: 'run', files: [], command: 'ls', description: null, isCut: false, changed: null, helper: null, ...patch });
const line = (id: string, step: Partial<Step>, [from, to]: [number, number | null], turn = 'now', patch: Partial<Extract<LineBody, { kind: 'step' }>> = {}): TalkLine => ({
  id, turn, saidAt: at(from), body: { kind: 'step', step: stepOf(step), state: to === null ? 'runs' : 'done', startedAt: at(from), endedAt: to === null ? null : at(to), returned: 'nothing', heldBack: null, notes: [], ...patch },
});
const turn = (id: string, isOver = false, [startedAt, isAsked]: [number, boolean] = [1, true]): TalkTurn => ({ id, startedAt: at(startedAt), askedAt: isAsked ? at(startedAt) : null, endedAt: isOver ? at(9) : null, ended: isOver ? { kind: 'whole' } : null, files: 0, added: 0, removed: 0, uncounted: 0, undo: null });
const by = (id: string) => ({ helper: { id, name: 'implementer' } });
const running = (id: string | null, task: string | null, patch: Partial<RunningSubagent> = {}): RunningSubagent => ({ number: 1, id, type: 'implementer', task, state: 'working', activity: 'active', step: null, sinceMs: null, startedAtMs: MINUTE, lifted: false, ...patch });
const listed = (...subagents: RunningSubagent[]): SubagentsNow => ({ running: subagents, readAtMs: 8 * MINUTE });
const hand = (id: string, description: string) => line(id, { tool: 'Agent', does: 'agent', command: null, description }, [1, null]);

describe('who works in a conversation', () => {
  const lines = [hand('h1', 'Fix the order tests'), hand('h2', 'Remove the old tabs'), line('a', by('one'), [2, 3]), line('b', by('two'), [2, 5]), line('c', by('one'), [6, 7])];
  const heard = createHeardSubagents()({ lines, turns: [turn('before', true, [0, true]), turn('now')], asks: [], stands: 'works' });

  it('names one that is done by the line that handed it its work, which was seen while it ran', () => {
    expect(handedBy(heard, 'Remove the old t…')).toBe('h2');
    const now = listed(running('one', 'Fix the order tests'));
    const rows = subagentRows(heard, now, linesThatHanded(heard, now.running, new Map([['two', 'h2']])));
    expect(rows.map(({ name, does }) => [name, does])).toEqual([['Fix the order tests', 'works'], ['Remove the old tabs', 'done']]);
    expect(rows[1]).toMatchObject({ beganAtMs: 2 * MINUTE, sinceMs: 5 * MINUTE });
  });

  it('takes no line for it where two say the same', () => {
    expect(handedBy(createHeardSubagents()({ lines: [hand('h1', 'Review'), hand('h2', 'Review')], turns: [], asks: [], stands: 'works' }), 'Review')).toBeNull();
    expect(subagentRows(heard, listed(), new Map())[0]!.name).toBe('implementer');
  });

  it('finds the line of one that was never seen at work where only one was open to it', () => {
    const later = [hand('h1', 'Find the code'), line('a', by('one'), [2, 3]), { ...line('h2', { tool: 'Agent', does: 'agent', command: null, description: 'Fix it' }, [4, 4]) }, line('b', by('two'), [5, 6])];
    const oneByOne = createHeardSubagents()({ lines: later, turns: [turn('now')], asks: [], stands: 'works' });
    expect([...linesThatHanded(oneByOne, [], new Map())]).toEqual([['one', 'h1'], ['two', 'h2']]);
    expect([...linesThatHanded(heard, [], new Map())], 'both were open to each').toEqual([]);
  });

  it('calls none done while the list of who runs is older than its last step, or is not read', () => {
    const doesOf = (now: SubagentsNow) => subagentRows(heard, now, new Map()).find(({ id }) => id === 'two')!.does;
    expect(doesOf({ running: [], readAtMs: 4 * MINUTE })).toBe('unsure');
    expect(doesOf({ running: null, readAtMs: 8 * MINUTE })).toBe('unsure');
    expect(doesOf(listed())).toBe('done');
  });

  it('puts who asks first, and leaves out those of a turn before', () => {
    const asks = [{ helper: { id: 'one', name: null }, askedAt: at(7) }] as unknown as OpenAsk[];
    const now = createHeardSubagents()({ lines: [...lines, line('old', by('three'), [0, 1], 'before')], turns: [turn('now', false, [2, true])], asks, stands: 'works' });
    const rows = subagentRows(now, listed(running('two', 'Remove the old tabs'), running('one', 'Fix the order tests')), new Map());
    expect(rows.map(({ id, does, sinceMs }) => [id, does, sinceMs])).toEqual([['one', 'waits', 7 * MINUTE], ['two', 'works', null]]);
  });

  it('opens nothing of one whose steps nobody told', () => {
    expect(subagentRows(heard, listed(running('four', 'Quiet work'), running(null, null, { number: 2 })), new Map()).filter(({ does }) => does === 'works').map(({ id, name }) => [id, name])).toEqual([[null, 'Quiet work'], [null, 'implementer']]);
  });

  it('keeps one that is done as its end has the lead begin a turn by itself, and lets it go at the next message', () => {
    const next = (isAsked: boolean) => createHeardSubagents()({ lines, turns: [turn('now', true), turn('next', true, [7.5, isAsked])], asks: [], stands: 'answered' });
    expect(subagentRows(next(false), listed(running('one', 'Fix the order tests')), new Map()).map(({ id, does }) => [id, does])).toEqual([['one', 'works'], ['two', 'done']]);
    expect(subagentRows(next(true), listed(running('one', 'Fix the order tests')), new Map()).map(({ id }) => id)).toEqual(['one']);
  });

  it('calls one that goes on after the turn done only once it is off the list, or the program is gone', () => {
    const over = (stands: 'answered' | 'ended') => createHeardSubagents()({ lines: [line('a', by('one'), [2, null])], turns: [turn('now', true)], asks: [], stands });
    const doesOf = (stands: 'answered' | 'ended', now: SubagentsNow) => subagentRows(over(stands), now, new Map())[0]!.does;
    expect(doesOf('answered', { running: null, readAtMs: 8 * MINUTE })).toBe('works');
    expect(doesOf('answered', listed())).toBe('done');
    expect(doesOf('ended', { running: null, readAtMs: 8 * MINUTE })).toBe('done');
  });

  it('is the same object until something it holds changed', () => {
    const read = createHeardSubagents();
    const [turns, asks] = [[turn('now')], []];
    const first = read({ lines, turns, asks, stands: 'works' });
    expect(read({ lines: [...lines, { id: 'w', turn: 'now', saidAt: null, body: { kind: 'words', text: 'Hm', shown: null, told: null, heard: { kind: 'growing' } } }], turns, asks, stands: 'works' })).toBe(first);
    expect(read({ lines: [...lines, line('d', by('one'), [8, null])], turns, asks, stands: 'works' })).not.toBe(first);
  });
});

it('tells one subagent in the order it worked, joining what it did in a row, with the running step apart', () => {
  const own = by('one');
  const read = (id: string, file: string) => line(id, { ...own, tool: 'Read', does: 'read', command: null, files: [file] }, [1, 1]);
  const { rows, now } = recordOf([read('a', 'x.ts'), read('b', 'y.ts'), line('other', by('two'), [1, 2]), line('c', own, [2, 3], 'now', { state: 'failed' }), read('d', 'x.ts'), line('e', own, [3, 4]), line('f', own, [5, null])], 'one');
  expect(rows.map(({ key, act, count, passedSince }) => [key, act, count, passedSince])).toEqual([['a', 'read', 2, false], ['c', 'ran', 1, true], ['d', 'read', 1, false], ['e', 'ran', 1, false]]);
  expect(now?.id).toBe('f');
});
