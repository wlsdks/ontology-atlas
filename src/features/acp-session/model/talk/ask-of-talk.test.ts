import { describe, expect, it } from 'vitest';

import type { Wanted } from '@/shared/contract/task-asks';

import { answersAll, requestOf } from './ask-of-talk';
import type { AskOfTalk } from './talk-contract';

const FOLDER = '/work/lamps';
const askOf = (what: Wanted, patch: Partial<AskOfTalk> = {}): AskOfTalk => ({ id: 'ask-1', askedAt: null, answerable: 'here', step: 'step-1', helper: null, elsewhere: null, what, ...patch });
const requestFor = (what: Wanted, patch?: Partial<AskOfTalk>) => requestOf(askOf(what, patch), { folder: FOLDER, sessionId: 's1' });
const tool = (name: string, fields: Record<string, string> = {}): Wanted => ({ kind: 'tool', name, fields: Object.entries(fields).map(([key, value]) => ({ name: key, value })) });
const write: Wanted = { kind: 'write', file: 'notes/a.md', text: 'one', others: [] };

describe('the request of a question', () => {
  it.each<[string, Wanted, object]>([
    ['a command', { kind: 'command', command: 'pnpm test', description: 'Run the tests', inBackground: true, limitMs: 5000, others: [] },
      { toolName: 'Bash', toolKind: 'execute', filePath: null, title: 'pnpm test', rawInput: { command: 'pnpm test', description: 'Run the tests', run_in_background: true, timeout: 5000 } }],
    ['an edit', { kind: 'edit', file: 'notes/a.md', before: 'one', after: 'two', everywhere: true, others: [] },
      { toolName: 'Edit', toolKind: 'edit', filePath: '/work/lamps/notes/a.md', rawInput: { file_path: '/work/lamps/notes/a.md', old_string: 'one', new_string: 'two', replace_all: true } }],
    ['a whole file', write, { toolName: 'Write', toolKind: 'edit', filePath: '/work/lamps/notes/a.md', rawInput: { file_path: '/work/lamps/notes/a.md', content: 'one' } }],
    ['a file outside the folder', { ...write, file: '/etc/hosts' }, { filePath: '/etc/hosts', toolKind: 'edit' }],
    ['a read', tool('Read', { file_path: 'notes/a.md' }), { toolKind: 'read', filePath: '/work/lamps/notes/a.md' }],
    ['a notebook', tool('NotebookEdit', { notebook_path: '/work/lamps/a.ipynb', new_source: 'x' }), { toolKind: 'edit' }],
    ['a tool nobody knows', tool('Rewrite', { file_path: 'notes/a.md' }), { toolKind: 'other', filePath: '/work/lamps/notes/a.md' }],
    ['a file named like a number', tool('Read', { file_path: '2026' }), { filePath: '/work/lamps/2026' }],
  ])('reads %s', (_, what, expected) => {
    expect(requestFor(what)).toMatchObject({ requestId: 'ask-1', toolCallId: 'step-1', reviewKind: 'permission', ...expected });
  });

  it('lets no other argument take the place of what the card shows', () => {
    const others = [{ name: 'file_path', value: '/etc/hosts' }, { name: 'content', value: 'other' }];
    expect(requestFor({ ...write, others }).rawInput).toEqual({ file_path: '/work/lamps/notes/a.md', content: 'one' });
    expect(requestFor(write, { arguments: { json: '{"file_path":"/etc/hosts","content":"other"}', isCut: false } }).rawInput).toEqual({ file_path: '/work/lamps/notes/a.md', content: 'one' });
  });

  it.each([
    ['said to be cut', { json: '{"file_path":"notes/a.md"}', isCut: true }],
    ['that are no arguments', { json: '{"file_path":', isCut: false }],
  ])('leaves arguments %s to the person', (_, args) => {
    expect(requestFor(write, { arguments: args }).onlyPerson).toBe('cut');
    expect(requestFor(tool('Read', { file_path: 'notes/a.md' }), { arguments: args }).onlyPerson).toBe('cut');
  });

  it('knows a tool of Atlas by what Rust says of it, never by the name of its server', () => {
    const asked = tool('mcp__atlas-vault__add_concept', { slug: 'domains/a' });
    expect(requestFor(asked)).toMatchObject({ toolName: 'mcp__other-atlas-vault__add_concept', reviewKind: 'permission', toolKind: 'other' });
    expect(requestFor(asked, { isAtlas: false }).reviewKind).toBe('permission');
    expect(requestFor(tool('mcp__atlas-7f3a__add_concept', { slug: 'domains/a' }), { isAtlas: true })).toMatchObject({ toolName: 'mcp__atlas-vault__add_concept', reviewKind: 'ontology-write' });
  });

  it('gives a choice and a plan to the person alone, and a choice nothing that allows', () => {
    const choice = requestFor({ kind: 'choice', questions: [{ text: 'Which?', takesSeveral: false, options: [{ label: 'A', description: '' }] }] });
    expect(choice).toMatchObject({ onlyPerson: 'choice', title: 'Which?' });
    expect(choice.options.some(({ kind }) => kind.startsWith('allow'))).toBe(false);
    expect(requestFor({ kind: 'plan', plan: '# Plan' })).toMatchObject({ onlyPerson: 'plan', rawInput: { plan: '# Plan' } });
  });
});

it('takes picks only where every question has one that fits', () => {
  const question = (takesSeveral: boolean) => ({ text: 'Which?', takesSeveral, options: [] });
  expect(answersAll([question(false), question(true)], [['A'], ['B', 'C']])).toBe(true);
  expect(answersAll([question(false)], [['A', 'B']])).toBe(false);
  expect(answersAll([question(false), question(true)], [['A']])).toBe(false);
  expect(answersAll([question(false)], [[' ']])).toBe(false);
});
