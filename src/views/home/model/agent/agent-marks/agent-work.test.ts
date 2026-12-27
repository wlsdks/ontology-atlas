import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TalkEvent, PendingPermission } from '@/features/agent-talk';
import type { FileAnswer, FileReason } from '@/shared/lib/open-vault/evidence-protocol';
import type { UndoChangedGroup, UndoConversationChanges } from '@/shared/lib/agent-undo';
import { agentMarksOf, type AgentMarks } from '@/widgets/ontology-map';

import { AgentWork, type TurnReport } from './agent-work';

const NO_AGENT_MARKS = agentMarksOf([], new Map());
const FOLDER = '/work/shop/ontology';
const AT = { openId: 1, revision: 1 } as never;
const ids = (...slugs: string[]) => new Map(slugs.map((slug) => [slug, `id:${slug}`]));

const touching = (concept: string, kind: FileReason['kind'] = 'path'): FileAnswer => ({ kind: 'touches', marks: [{ concept, note: concept, reason: kind === 'near' ? { kind, folder: 'r' } : { kind } }] });
const user = (id: string): TalkEvent => ({ kind: 'user', id, text: 'go' });
type Tool = Extract<TalkEvent, { kind: 'tool' }>;
const atlas = (id: string, tool: string, rawInput: unknown, status = 'in_progress'): Tool => ({ kind: 'tool', id, title: `mcp__atlas-vault__${tool}`, toolKind: 'other', status, rawInput });
const file = (id: string, path: string, toolKind = 'read', status = 'in_progress'): Tool => ({ kind: 'tool', id, title: `${toolKind} ${path}`, toolKind, status, rawInput: { file_path: path }, locations: [{ path, line: null }] });
const done = (tool: Tool): Tool => ({ ...tool, status: 'completed' });

function setUp() {
  const published = new Map<string, AgentMarks>();
  const files = new Map<string, FileAnswer>();
  const undo: { list: UndoConversationChanges | null; closed: boolean; listeners: ((id: string) => void)[] } = { list: null, closed: false, listeners: [] };
  const conceptsOf = vi.fn((_at: unknown, _look: number, paths: readonly string[]) => Promise.resolve(paths.map((path) => files.get(path) ?? { kind: 'no-concept' as const })));
  const work = new AgentWork({
    conceptsOf, filesPerQuestion: 200,
    isTracked: (_folder, path) => Promise.resolve(path.endsWith('.md')),
    readChanges: () => Promise.resolve(undo.list),
    onUndoChanges: (listener) => { undo.listeners.push(listener); return () => {}; },
    recordClosed: () => Promise.resolve(undo.closed),
    publish: (folder, marks) => published.set(folder, marks),
  });
  const report = (events: TalkEvent[], more: Partial<TurnReport> = {}) => work.report({
    agentId: 'map', agentName: 'Agent', runtimeId: 'agent', folder: FOLDER, sessionId: 's', running: true, events, pending: null, ...more,
  });
  const marks = (folder = FOLDER) => published.get(folder) ?? NO_AGENT_MARKS;
  const arrive = () => vi.advanceTimersByTimeAsync(0);
  return { work, report, marks, files, undo, conceptsOf, arrive };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const group = (id: string, turn: number, paths: string[], more: Partial<UndoChangedGroup> = {}): UndoChangedGroup => ({
  id, turn, undone: false, undoUnfinished: false, mayHoldOthers: false, files: paths.map((path) => ({ path, change: 'modified', heldBack: null })), ...more,
});
const list = (...groups: UndoChangedGroup[]): UndoConversationChanges => ({ conversationId: 's', groups, unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });

describe('a turn on the map', () => {
  it('lights every concept one call names, past the three a chat row shows', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b', 'c', 'd', 'e'), at: AT, look: 0 });
    report([user('1'), atlas('g', 'get_concepts', { slugs: ['a', 'b', 'c', 'd', 'e', 'unknown'] })]);
    expect([...marks().read.keys()]).toEqual(['id:a', 'id:b', 'id:c', 'id:d', 'id:e']);
    expect(marks().rings[0]).toMatchObject({ concept: 'id:a', count: 5, state: 'open', verb: 'reading' });
  });

  it('marks nothing for a conversation told again, nor for one that is not at work', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    report([user('0'), { ...done(atlas('g', 'patch_concept', { slug: 'a' })), replayed: true }], { running: false });
    expect(marks()).toEqual(NO_AGENT_MARKS);
    report([user('1'), { ...done(atlas('g', 'patch_concept', { slug: 'a' })), replayed: true }]);
    expect(marks().read.size + marks().changed.size + marks().rings.length).toBe(0);
  });

  it('changes a concept only once its write finished well', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    const write = atlas('w', 'patch_concept', { slug: 'a' });
    report([user('1'), write]);
    expect(marks().changed.size).toBe(0);
    report([user('1'), { ...write, status: 'failed' }]);
    expect(marks().changed.size).toBe(0);
    expect(marks().read.size).toBe(0);
    report([user('1'), done(write)]);
    expect(marks().changed).toEqual(new Set(['id:a']));
  });

  it('a relation changes the concept it starts from and reads the other', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    report([user('1'), done(atlas('w', 'add_relation', { from: 'a', to: 'b' }))]);
    expect([...marks().changed]).toEqual(['id:a']);
    expect([...marks().read.keys()]).toEqual(['id:a', 'id:b']);
  });

  it('a new concept is marked only once the folder holds it, and its call stands at its domain', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('domain'), at: AT, look: 0 });
    report([user('1'), done(atlas('w', 'add_concept', { slug: 'new', domain: 'domain' }))]);
    expect(marks().rings[0]!.concept).toBe('id:domain');
    expect(marks().changed.size).toBe(0);
    work.setGraph(FOLDER, { ids: ids('domain', 'new'), at: AT, look: 0 });
    expect([...marks().changed]).toEqual(['id:new']);
  });

  it('a concept that leaves the folder takes its marks with it', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    report([user('1'), done(atlas('w', 'patch_concept', { slug: 'a' }))]);
    expect(marks().rings).toHaveLength(1);
    work.setGraph(FOLDER, { ids: ids('b'), at: AT, look: 0 });
    expect(marks().rings.length + marks().read.size + marks().changed.size).toBe(0);
  });

  it('a stop ends what was open and keeps what was written', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    const events = [user('1'), done(atlas('w', 'patch_concept', { slug: 'a' })), atlas('r', 'patch_concept', { slug: 'b' })];
    report(events);
    report(events, { running: false, sessionId: null });
    expect(marks().rings).toEqual([]);
    expect(marks().read.size).toBe(0);
    expect([...marks().changed]).toEqual(['id:a']);
  });

  it('the next request clears what the last one changed', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    const events = [user('1'), done(atlas('w', 'patch_concept', { slug: 'a' }))];
    report(events);
    report(events, { running: false, sessionId: null });
    report([...events, user('2')]);
    expect(marks().changed.size).toBe(0);
  });

  it('waits where the approval is asked, even before the call has a row', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    const pending = { request: { toolCallId: 'w', toolName: 'mcp__atlas-vault__patch_concept', toolKind: 'other', title: null, filePath: null, rawInput: { slug: 'a' } } } as unknown as PendingPermission;
    report([user('1')], { pending });
    expect(marks().rings[0]).toMatchObject({ concept: 'id:a', state: 'waiting', verb: 'editing' });
  });

  it('waits where the approval is asked when the row says nothing of the place yet', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    const pending = { request: { toolCallId: 'w', toolName: 'mcp__atlas-vault__patch_concept', toolKind: 'other', title: null, filePath: null, rawInput: { slug: 'a' } } } as unknown as PendingPermission;
    report([user('1'), atlas('w', 'patch_concept', {})], { pending });
    expect(marks().rings).toMatchObject([{ concept: 'id:a', state: 'waiting', verb: 'editing' }]);
  });

  it('the last place leaves after ninety silent seconds, and comes back with the next word', async () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    const events = [user('1'), done(atlas('r', 'get_concept', { slug: 'a' }))];
    report(events);
    await vi.advanceTimersByTimeAsync(89_000);
    expect(marks().rings).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(marks().rings).toEqual([]);
    report([...events, { kind: 'agent', id: 'x', text: 'so' }]);
    expect(marks().rings).toHaveLength(1);
  });

  it('a folder left keeps its marks, and they are not the next folder\'s', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    report([user('1'), done(atlas('w', 'patch_concept', { slug: 'a' }))]);
    work.leaveGraph(FOLDER);
    work.setGraph('/work/other', { ids: ids('a'), at: AT, look: 0 });
    expect(marks('/work/other')).toEqual(NO_AGENT_MARKS);
    expect([...marks().changed]).toEqual(['id:a']);
  });

  it('a folder left at rest is told its concepts again, and its marks never leave meanwhile', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    const events = [user('1'), done(atlas('w', 'patch_concept', { slug: 'a' }))];
    report(events);
    report(events, { running: false, sessionId: null });
    const left = marks();
    work.leaveGraph(FOLDER);
    work.setGraph('/work/other', { ids: ids('a'), at: AT, look: 0 });
    work.leaveGraph('/work/other');
    // Its screen speaks of an agent outside before the folder's concepts have been read again.
    work.setOutside(FOLDER, null);
    expect(marks()).toBe(left);
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    expect(marks()).toEqual(left);
  });

  it('a turn that goes on in the folder left still finds the concepts it names', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    report([user('1'), atlas('r', 'get_concept', { slug: 'a' })]);
    work.leaveGraph(FOLDER);
    work.setGraph('/work/other', { ids: ids('a'), at: AT, look: 0 });
    report([user('1'), done(atlas('r', 'get_concept', { slug: 'a' })), done(atlas('w', 'patch_concept', { slug: 'b' }))]);
    expect([...marks().changed]).toEqual(['id:b']);
  });
});

describe('a file and its concept', () => {
  it('asks once for all files, holds the ring meanwhile, and never marks a file no concept holds', async () => {
    const { work, report, marks, files, conceptsOf, arrive } = setUp();
    files.set('src/cart.ts', touching('a'));
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 3 });
    const before = done(atlas('r', 'get_concept', { slug: 'b' }));
    report([user('1'), before, file('f', 'src/cart.ts')]);
    expect(marks().rings[0]!.concept).toBe('id:b');
    await arrive();
    expect(marks().rings[0]).toMatchObject({ concept: 'id:a', file: 'cart.ts', state: 'open' });
    report([user('1'), before, done(file('f', 'src/cart.ts')), file('g', 'src/unknown.ts')]);
    await arrive();
    expect(marks().rings).toEqual([]);
    expect(conceptsOf.mock.calls.map((call) => call[2])).toEqual([['src/cart.ts'], ['src/unknown.ts']]);
  });

  it('marks what a path ties to the file, never a name in a text or a folder nearby', async () => {
    const { work, report, marks, files, arrive } = setUp();
    files.set('/r/a.ts', touching('a')).set('/r/b.ts', touching('b', 'text')).set('/r/c.ts', touching('c', 'near')).set('/r/d.md', touching('d', 'document'));
    work.setGraph(FOLDER, { ids: ids('a', 'b', 'c', 'd'), at: AT, look: 0 });
    report([user('1'), ...['a.ts', 'b.ts', 'c.ts', 'd.md'].map((name) => done(file(name, `/r/${name}`, 'edit')))]);
    await arrive();
    expect(marks().changed).toEqual(new Set(['id:a', 'id:d']));
  });

  it('a command and a search have no place', async () => {
    const { work, report, marks, conceptsOf, arrive } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    report([user('1'), file('f', 'src/cart.ts', 'search'), file('g', 'src/cart.ts', 'execute')]);
    await arrive();
    expect(conceptsOf).not.toHaveBeenCalled();
    expect(marks().rings).toEqual([]);
  });

  it('drops an answer about a folder opened anew meanwhile, and asks that one', async () => {
    const { work, report, marks, files, conceptsOf, arrive } = setUp();
    files.set('a.ts', touching('a'));
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    report([user('1'), file('f', 'a.ts')]);
    work.setGraph(FOLDER, { ids: ids('a'), at: { openId: 2, revision: 1 } as never, look: 0 });
    await arrive();
    await arrive();
    expect(conceptsOf).toHaveBeenCalledTimes(2);
    expect(marks().rings[0]!.concept).toBe('id:a');
  });

  it('asks again about a file just written once the folder has moved on', async () => {
    const { work, report, marks, files, arrive } = setUp();
    work.setGraph(FOLDER, { ids: ids('a'), at: AT, look: 0 });
    report([user('1'), done(file('f', `${FOLDER}/new.md`, 'edit'))]);
    await arrive();
    expect(marks().changed.size).toBe(0);
    files.set(`${FOLDER}/new.md`, touching('new'));
    work.setGraph(FOLDER, { ids: ids('a', 'new'), at: { openId: 1, revision: 2 } as never, look: 0 });
    await arrive();
    expect([...marks().changed]).toEqual(['id:new']);
  });
});

describe('the undo list has the last word', () => {
  async function ended(after: UndoConversationChanges | null) {
    const at = setUp();
    at.undo.closed = true;
    at.undo.list = list(group('old', 1, ['z.md']));
    for (const slug of ['a', 'b', 'c', 'z']) at.files.set(`${FOLDER}/${slug}.md`, touching(slug));
    at.files.set('/r/code.ts', touching('c'));
    at.work.setGraph(FOLDER, { ids: ids('a', 'b', 'c', 'z'), at: AT, look: 0 });
    const events = [user('1'), done(atlas('1', 'patch_concept', { slug: 'a' })), done(file('2', '/r/code.ts', 'edit'))];
    at.report(events);
    await at.arrive();
    at.undo.list = after;
    at.report(events, { running: false });
    await at.arrive();
    await at.arrive();
    return at;
  }

  it('adds what the calls missed, removes what was not written, and leaves files it does not keep', async () => {
    const { marks } = await ended(list(group('old', 1, ['z.md']), group('w', 2, ['b.md'])));
    expect([...marks().changed].sort()).toEqual(['id:b', 'id:c']);
    expect(marks().runs[0]!.phase).toBe('ended');
  });

  it('keeps what the calls said when there is no list', async () => {
    const { marks } = await ended(null);
    expect([...marks().changed].sort()).toEqual(['id:a', 'id:c']);
  });

  it('clears an undone write, but not a file another standing write touched, nor a half-finished undo', async () => {
    const { marks, undo, arrive } = await ended(list(group('w1', 2, ['a.md', 'b.md']), group('w2', 2, ['b.md'])));
    expect([...marks().changed].sort()).toEqual(['id:a', 'id:b', 'id:c']);
    const undoing = async (more: Partial<UndoChangedGroup>) => {
      undo.list = list(group('w1', 2, ['a.md', 'b.md'], more), group('w2', 2, ['b.md']));
      undo.listeners.forEach((listener) => listener('s'));
      await arrive();
    };
    await undoing({ undone: true, undoUnfinished: true });
    expect(marks().changed.has('id:a')).toBe(true);
    await undoing({ undone: true });
    expect([...marks().changed].sort()).toEqual(['id:b', 'id:c']);
  });
});

describe('two agents on one folder', () => {
  it('each has its ring and its name, and one ending keeps the other', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    report([user('1'), atlas('r', 'get_concept', { slug: 'a' })]);
    report([user('1'), atlas('r', 'get_concept', { slug: 'b' })], { agentId: 'two', agentName: 'Other', runtimeId: 'other', sessionId: null });
    expect(marks().rings.map((ring) => [ring.agentName, ring.concept])).toEqual([['Agent', 'id:a'], ['Other', 'id:b']]);
    work.gone(FOLDER, 'two');
    expect(marks().rings.map((ring) => [ring.agentName, ring.concept])).toEqual([[null, 'id:a']]);
  });

  it('one outside the app shows where it is and never a change; our own heartbeat is not another agent', () => {
    const { work, report, marks } = setUp();
    work.setGraph(FOLDER, { ids: ids('a', 'b'), at: AT, look: 0 });
    vi.setSystemTime(1_000);
    work.setOutside(FOLDER, { name: 'cli', slug: 'b', toldAtMs: 900 });
    expect(marks().rings[0]).toMatchObject({ concept: 'id:b' });
    expect(marks().read.get('id:b')).toBe('newest');
    expect(marks().changed.size).toBe(0);
    work.setOutside(FOLDER, { name: 'agent', slug: 'b', toldAtMs: 950 });
    const events = [user('1'), atlas('r', 'get_concept', { slug: 'a' })];
    report(events);
    expect(marks().rings.map((ring) => ring.concept)).toEqual(['id:a']);
    report(events, { running: false, sessionId: null });
    expect(marks().rings).toEqual([]);
  });
});
