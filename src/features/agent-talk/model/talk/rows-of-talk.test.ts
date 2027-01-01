import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { KeptDetail, LineBody, StepState } from '@/shared/contract/task-asks';
import { changed, did, lineOf, ran, readOf, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import type { TalkEvent } from '../conversation/talk-events';
import { failureOfStep, planEntriesOf, readsDetail, REFUSED_WITHOUT_A_REASON, rowOf, withRow } from './rows-of-talk';

const row = (body: LineBody, detail: KeptDetail | null = null) => rowOf(lineOf('l1', body), { folder: '/work/lamps', detail });

describe('the row of a line', () => {
  it.each<[string, LineBody, object | null]>([
    ['words', saidOf('Done.'), { kind: 'agent', text: 'Done.' }],
    ['words with a mask', { ...saidOf('TOKEN=abc123'), shown: 'TOKEN=••••' } as LineBody, { kind: 'agent', text: 'TOKEN=abc123', shown: 'TOKEN=••••' }],
    ['no word yet', saidOf(''), null],
    ['what a person typed', { kind: 'person', text: 'Go on', added: null, written: 'elsewhere' }, { kind: 'user', text: 'Go on', fromPerson: true }],
    ['a command', ran('pnpm test'), { kind: 'tool', toolKind: 'execute', title: 'pnpm test', status: 'completed', rawInput: { command: 'pnpm test' } }],
    ['a read', readOf('src/a.ts'), { kind: 'tool', toolKind: 'read', title: 'Read', rawInput: { file_path: '/work/lamps/src/a.ts' } }],
    ['a change', changed('src/a.ts', 2, 1), { kind: 'tool', toolKind: 'edit', title: 'Edit' }],
    ['a tool of a server', did({ tool: 'mcp__maps__find', does: 'read' }), { title: 'mcp__maps__find', toolKind: 'other' }],
    ['a gap', { kind: 'gap', sinceAt: null }, { kind: 'notice', text: 'talk-gap' }],
    ['an allow, which its row shows', { kind: 'answer', step: null, helper: null, asked: { kind: 'plan', plan: '' }, answer: { kind: 'allowed' } }, null],
    ['what was picked', { kind: 'answer', step: null, helper: null, asked: { kind: 'choice', questions: [] }, answer: { kind: 'chose', picked: [['A', 'B'], ['C']] } }, { kind: 'notice', text: 'talk-chose', detail: 'A, B · C' }],
  ])('draws %s', (_, body, expected) => {
    if (expected === null) expect(row(body)).toBeNull();
    else expect(row(body)).toMatchObject({ id: 'l1', ...expected });
  });

  it.each<[StepState, object]>([
    ['runs', { status: 'in_progress' }], ['done', { status: 'completed' }], ['failed', { status: 'failed' }],
    ['refused', { status: 'failed', refused: true }], ['stopped', { status: 'cancelled' }], ['not-told', { status: 'unknown' }],
  ])('says of a step that is %s only that', (state, expected) => {
    expect(row(ran('ls', state))).toMatchObject(expected);
  });

  it('reads the whole of a call of Atlas, and of no other server of that name', () => {
    const step = { tool: 'mcp__atlas-7f__get_concepts', does: 'read' as const, files: [], command: null, description: null, changed: null, helper: null, isCut: false, isAtlas: true };
    expect(readsDetail(step)).toBe(true);
    expect(readsDetail({ ...step, tool: 'mcp__atlas-vault__get_concepts', isAtlas: false })).toBe(false);
    expect(row(did(step), { given: { kind: 'tool', name: step.tool, fields: [{ name: 'slugs', value: '["domains/a"]' }] }, returned: { text: '{"concepts":[]}', shows: { kind: 'all' } } }))
      .toMatchObject({ title: 'mcp__atlas-vault__get_concepts', rawInput: { slugs: ['domains/a'] } });
  });

  it('reads what a use of the hand gave back, which names its record', () => {
    const step = { tool: 'mcp__atlas-hand__press', does: 'other' as const, files: [], command: null, description: null, changed: null, helper: null, isCut: false, isAtlas: false };
    expect(readsDetail(step)).toBe(true);
    expect(row(did(step), { given: null, returned: { text: 'pressed\natlas-record: 7f', shows: { kind: 'all' } } }))
      .toMatchObject({ title: 'mcp__atlas-hand__press', rawOutput: [{ text: 'pressed\natlas-record: 7f' }] });
  });
});

it('keeps its own list as the plan and not as a row', () => {
  expect(row(did({ tool: 'TodoWrite', does: 'other' }))).toBeNull();
  const todos = [{ content: 'Read', status: 'completed' }];
  expect(planEntriesOf({ given: { kind: 'tool', name: 'TodoWrite', fields: [{ name: 'todos', value: JSON.stringify(todos) }] }, returned: null })).toEqual([{ priority: 'medium', ...todos[0] }]);
  expect(planEntriesOf(null)).toBeNull();
});

it('puts a row in its own place, else before the one that follows it', () => {
  const rows: TalkEvent[] = [{ kind: 'agent', id: 'a', text: 'a' }, { kind: 'agent', id: 'c', text: 'c' }];
  expect(withRow(rows, { kind: 'agent', id: 'b', text: 'b' }, 'c').map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  expect(withRow(rows, { kind: 'agent', id: 'd', text: 'd' }).map(({ id }) => id)).toEqual(['a', 'c', 'd']);
  expect(withRow(rows, { kind: 'agent', id: 'a', text: 'A' })[0]).toMatchObject({ text: 'A' });
});

describe('why a step failed', () => {
  const returned = (text: string): KeptDetail => ({ given: null, returned: { text, shows: { kind: 'all' } } });

  it('is the first line of what it gave back, but not what Atlas told the agent of the person\'s refusal', () => {
    const line = lineOf('c1', ran('ls'));
    expect(failureOfStep(line, returned('\nNo such folder.\nmore'))).toMatchObject({ detail: 'No such folder.' });
    expect(failureOfStep(line, returned('The person refused this.'))).toBeNull();
  });

  it.each([['claude', 'REFUSED', REFUSED_WITHOUT_A_REASON.slice(0, -1)], ['codex', 'NO_REASON', REFUSED_WITHOUT_A_REASON]])('knows the words Atlas refuses with to %s', (program, name, words) => {
    const answers = readFileSync(`src-tauri/crates/agent-programs/src/${program}/answer.rs`, 'utf8');
    expect(answers).toContain(`const ${name}: &str = "${words}";`);
  });
});
