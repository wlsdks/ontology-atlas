/** A `.tsx` file so that it runs in a window: the undo store answers only inside the app's. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The app's undo store as its commands answer: every conversation's write groups, oldest first. */
const native = vi.hoisted(() => {
  interface Group { id: string; turn: number; undone: boolean; undoUnfinished: boolean; mayHoldOthers: boolean; files: { path: string; change: 'modified' | 'created'; heldBack: null }[] }
  const store = {
    groups: new Map<string, Group[]>(),
    /** What the agent wrote since the last scan; the turn's end records it. */
    unscanned: new Map<string, string[]>(),
    turn: new Map<string, number>(),
    unrecorded: new Set<string>(),
    refuse: new Set<string>(),
    /** Groups whose undo the store cannot carry out. */
    broken: new Set<string>(),
    unlisted: new Set<string>(),
    undoCalls: [] as Array<string | null>,
    /** The store scans the folder before it closes a turn's record; a case can hold that scan. */
    scanned: Promise.resolve(),
  };
  const changes = (id: string) => ({
    conversationId: id, groups: (store.groups.get(id) ?? []).map((group) => ({ ...group })), unrecorded: store.unrecorded.has(id), cutShort: null, changedByOthers: [], cannotTell: [],
  });
  const invoke = async (command: string, args: { conversationId: string; groupId?: string | null; unsaved?: string[] }) => {
    const id = args.conversationId;
    const groups = store.groups.get(id) ?? [];
    if (command === 'agent_undo_begin_turn') {
      store.turn.set(id, (store.turn.get(id) ?? 0) + 1);
      return { turnId: String(store.turn.get(id)) };
    }
    if (command === 'agent_undo_end_turn') {
      await store.scanned;
      const wrote = (store.unscanned.get(id) ?? []).map((group) => ({ id: group, turn: store.turn.get(id)!, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [`${group}.md`, 'shared.md'].map((path) => ({ path, change: 'modified' as const, heldBack: null })) }));
      store.unscanned.delete(id);
      store.groups.set(id, [...groups, ...wrote]);
      return undefined;
    }
    if (command === 'agent_undo_changes') return changes(id);
    if (command === 'agent_undo_undo') {
      const groupId = args.groupId ?? null;
      store.undoCalls.push(groupId);
      if (groupId !== null && store.broken.has(groupId)) throw new Error('undo-write-failed');
      if (groupId !== null && store.unlisted.has(groupId)) throw new Error('unknown-group');
      const underWords = groups.find((group) => group.id === groupId)?.files.find((file) => file.change === 'created' && args.unsaved?.includes(file.path.replace(/\.md$/u, '')));
      if (underWords) return { restored: [], refused: [{ id: groupId, files: [{ path: underWords.path, reason: 'edited' }] }], changes: changes(id) };
      const refused = groupId !== null && store.refuse.has(groupId);
      store.groups.set(id, groups.map((group) => (!refused && (groupId === null || group.id === groupId) ? { ...group, undone: true } : group)));
      return { restored: [], refused: refused ? [{ id: groupId, files: [{ path: 'a.md', reason: 'laterWrite' }] }] : [], changes: changes(id) };
    }
    throw new Error(command);
  };
  return { store, invoke };
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true }));

import type { TalkEvent, TalkTurnCompletion } from '@/features/agent-talk';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { answerOutcome, ownDraftKey, type DocumentAnswers } from '@/features/question-answer';
import { workCardHoldsSeat, workRuns } from '@/features/work-run';
import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { beginUndoTurn, endUndoTurn } from '@/shared/lib/agent-undo';

import type { AgentTalkPanelProps } from '../../ui/chat-panel/chat-panel-props';
import { keptPanels, type KeptPanel } from '../kept-panels';
import { createAnswerTurns, answerTurnKey, type AnswerSend } from './answer-turns';
import { conversationRequests } from './conversation-request';
import type { QuestionAnswer } from './question-answer';

const ROOT = '/vault';
const KEEP = 'unknowns:/vault:claude';
const SESSION = 'session-1';
const KEY = answerTurnKey(ROOT, 'capabilities/refund', 'Who approves?');

/** The document as it stands on disk; a case moves it as an agent would. */
let disk: Map<string, DocumentAnswers | null>;
let held: Map<string, { props: AgentTalkPanelProps; withdraw: () => void }>;
let panel: Pick<KeptPanel, 'busy' | 'stop'> | null;
const keeperListeners = new Set<() => void>();
const released: string[] = [];

const question = (statement: string) => ({ line: 1, statement });
const passage = (text: string, under: string | null = null) => ({ line: 9, text, marks: [] as number[], stamp: "(a person's answer, 2026-12-22)", under });

const read = vi.fn(async (_root: string, slug: string) => disk.get(slug) ?? null);
const buildRequest: QuestionAnswer['buildRequest'] = (input) => `Record: ${input.answer} for ${input.question}`;

const keeper = {
  read: () => (panel ? [{ key: KEEP, ...panel, props: held.get(KEEP)?.props } as KeptPanel] : []),
  subscribe: (listener: () => void) => {
    keeperListeners.add(listener);
    return () => keeperListeners.delete(listener);
  },
  hold: (key: string, props: AgentTalkPanelProps, withdraw: () => void) => {
    held.set(key, { props, withdraw });
  },
  release: (key: string) => {
    released.push(key);
    held.delete(key);
  },
};

let turns: ReturnType<typeof createAnswerTurns>;

function answer(over: Partial<AnswerSend> = {}): AnswerSend {
  return {
    conversation: {
      route: 'agent',
      folder: { id: 'folder-a', name: 'vault' },
      dockProps: { keepKey: KEEP, runtimeId: 'claude', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: true },
    },
    slug: 'capabilities/refund', statement: 'Who approves?', typed: 'The lead.', locale: 'en', from: 'forYou', ...over,
  };
}

const turnNow = (key = KEY) => turns.read().get(key) ?? null;
const heldText = () => held.get(KEEP)!.props.openingRequest!.text;
const tool = (id: string, path: string): Extract<TalkEvent, { kind: 'tool' }> => ({
  kind: 'tool', id, title: `Edit ${path}`, toolKind: 'edit', status: 'completed', rawInput: { file_path: `${ROOT}/${path}` },
});

/** Ends the turn the store last opened for the conversation. */
const endOpenTurn = (id: string) => endUndoTurn(id, String(native.store.turn.get(id)));

/** The conversation's panel starts the held request, as `sendTurn` does: told first, then snapshot. */
async function agentStarts(text = heldText()) {
  const start = { runtimeId: 'claude', sessionId: SESSION, vaultRoot: ROOT, userEventId: 'u', text, startedAt: '' };
  const observer = turns.reportsOf(KEEP).onTurnStarted(start);
  await beginUndoTurn(ROOT, SESSION);
  return async (events: TalkEvent[] = [], ended: TalkTurnCompletion['outcome'] = 'completed') => {
    void endOpenTurn(SESSION);
    await observer?.({ ...start, endedAt: '', outcome: ended, stopReason: null, events });
  };
}

const agentWrites = (...groups: string[]) => native.store.unscanned.set(SESSION, groups);

beforeEach(() => {
  disk = new Map([['capabilities/refund', { questions: [question('Who approves?')], passages: [] }]]);
  held = new Map();
  panel = null;
  released.length = 0;
  for (const map of [native.store.groups, native.store.unscanned, native.store.turn]) map.clear();
  native.store.unrecorded.clear();
  native.store.refuse.clear();
  native.store.broken.clear();
  native.store.unlisted.clear();
  native.store.undoCalls.length = 0;
  native.store.scanned = Promise.resolve();
  workRuns.enterFolderRoot(ROOT);
  workRuns.leaveFolder('folder-a', 0);
  turns = createAnswerTurns({ read, buildRequest, outcome: answerOutcome }, keeper);
});

afterEach(async () => {
  // A case that failed midway must not leave its undo turn open for the next.
  for (const id of [SESSION, 'api-key-chat']) await endOpenTurn(id);
  turns.reset();
  conversationRequests.reset();
  chatWaits.reset();
  workRuns.reset();
  keptPanels.reset();
  read.mockReset().mockImplementation(async (_root, slug) => disk.get(slug) ?? null);
});

describe('sending an answer', () => {
  it('sends a correction for a document that asks nothing, and shows it back on Review', async () => {
    disk.set('capabilities/refund', { questions: [], passages: [] });
    const key = ownDraftKey('correction', ROOT, 'capabilities/refund');
    expect(await turns.send(answer()), 'an answer needs its question').toBe('gone');
    expect(await turns.send(answer({ statement: 'Refund', subject: 'correction', cited: ['src/a.ts:L1-L2'], from: 'review' }))).toBe('sent');
    expect(turnNow(key)).toMatchObject({ phase: 'connecting', subject: 'correction' });
    expect(turns.sentFrom(KEEP)).toEqual(DESTINATION_ADDRESS.changes);
    const ends = await agentStarts();
    agentWrites('capabilities/refund');
    disk.set('capabilities/refund', { questions: [], passages: [passage('It pays back in full.')] });
    await ends([tool('t', 'capabilities/refund.md')]);
    expect(turnNow(key)).toMatchObject({ phase: 'settled', outcome: 'written', passage: { text: 'It pays back in full.' } });
  });

  it('holds the conversation with the one request, and reports connecting', async () => {
    expect(await turns.send(answer())).toBe('sent');
    expect(held.get(KEEP)!.props).toMatchObject({ sessionEnabled: true, openingRequest: { text: 'Record: The lead. for Who approves?' } });
    expect(turnNow()).toMatchObject({ phase: 'connecting', typed: 'The lead.', agent: 'Claude Code', from: 'forYou' });
  });

  it.each<[string, string, () => void | Promise<unknown>]>([
    ['working', 'a mapping run between its requests', () => void workRuns.beginMapping({ folder: ROOT, folderName: 'vault', project: null, agent: 'Claude', figures: null, startedAt: 1 })],
    ['working', 'a scheduled run', () => void workRuns.beginScheduled({ id: 'r', roundId: 'r', name: 'Nightly', lane: 'ontology', folder: 'folder-a', startedAt: 1 })],
    ['working', 'an API-key conversation or an investigation, by its undo turn', () => beginUndoTurn(ROOT, 'api-key-chat')],
    ['working', "another screen's turn", () => void workRuns.beginTurn({ folder: 'folder-a', folderName: 'vault', owner: 'library', runtimeId: 'claude', agent: 'Claude', door: 'compile', request: '', startedAt: 1, stop: null })],
    ['stopped', 'a conversation waiting for permission', () => chatWaits.open('w', { agent: 'Claude', folderName: 'vault', folderRoot: ROOT, since: 1 })],
  ])('answers %s and starts nothing beside %s', async (result, _name, begin) => {
    await begin();
    expect(await turns.send(answer())).toBe(result);
    expect([...held.keys()]).toEqual([]);
    expect(conversationRequests.read(ROOT)).toBeNull();
  });

  /** The map's conversation at rest, whose agent left something behind. */
  const leaveCommand = (work: 'running' | 'perhaps', key = 'map:/vault:claude') => {
    keptPanels.seat(key, { runtimeId: 'claude', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: false });
    keptPanels.agentReporter(key)(true, { work, commands: [], end: () => {}, look: () => {} });
    keptPanels.leave(key);
  };

  it.each(['running', 'perhaps'] as const)('ends no command of another conversation that is %s', async (work) => {
    leaveCommand(work);
    expect(await turns.send(answer()), 'the answer would end it').toBe(work);
    expect([...held.keys()]).toEqual([]);
    expect(conversationRequests.read(ROOT)).toBeNull();
  });

  it('goes to the conversation that left the command itself, which ends nothing', async () => {
    leaveCommand('running', KEEP);
    expect(await turns.send(answer())).toBe('sent');
  });

  it('holds its own folder until its result is told, and no longer', async () => {
    const seen: string[] = [];
    const watch = turns.subscribe(() => seen.push(`${turnNow()?.phase ?? 'none'} ${turns.underWay(ROOT)}`));
    expect(turns.underWay(ROOT)).toBe(false);
    await turns.send(answer());
    const ends = await agentStarts();
    expect(turns.underWay('/other')).toBe(false);
    await ends();
    await turns.send(answer());
    turns.cancel(KEY);
    watch();
    expect([...new Set(seen)]).toEqual(['connecting true', 'writing true', 'reading true', 'settled false', 'none false']);
  });

  it('looks at the folder again once the document was read', async () => {
    read.mockImplementationOnce(async () => {
      chatWaits.open('w', { agent: 'Claude', folderName: 'vault', folderRoot: ROOT, since: 1 });
      return disk.get('capabilities/refund')!;
    });
    expect(await turns.send(answer())).toBe('stopped');
    expect(held.size).toBe(0);
  });

  it('starts one of two answers pressed at once', async () => {
    disk.get('capabilities/refund')!.questions.push(question('How long?'));
    expect(await Promise.all([turns.send(answer()), turns.send(answer({ statement: 'How long?' }))])).toEqual(['sent', 'working']);
    expect(turns.read().size).toBe(1);
  });

  it('answers gone, and sends nothing, for a question its document no longer asks', async () => {
    disk.set('capabilities/refund', { questions: [question('Who approves a refund?')], passages: [] });
    expect(await turns.send(answer())).toBe('gone');
    expect(held.size).toBe(0);
    expect(turns.read().size).toBe(0);
  });

  it.each([
    ['refuses the read', () => read.mockRejectedValueOnce(new Error('vault-root-not-granted'))],
    ['gives no document', () => read.mockResolvedValueOnce(null)],
  ])('answers unread, and takes nothing, when the folder %s; the next press sends', async (_how, fail) => {
    fail();
    expect(await turns.send(answer())).toBe('unread');
    expect(held.size).toBe(0);
    expect(turns.read().size).toBe(0);
    expect(conversationRequests.read(ROOT)).toBeNull();
    expect(workRuns.activeTurn('folder-a')).toBeNull();
    expect(await turns.send(answer())).toBe('sent');
    expect(held.size).toBe(1);
  });

  it('says there is no agent before it reads anything', async () => {
    const sent = answer();
    expect(await turns.send({ ...sent, conversation: { ...sent.conversation, route: 'unavailable' } })).toBe('noAgent');
    expect(read).not.toHaveBeenCalled();
  });
});

describe('before the agent starts', () => {
  it('cancel takes the request back, lets the conversation go and leaves no card', async () => {
    await turns.send(answer());
    turns.cancel(KEY);
    expect(released).toEqual([KEEP]);
    expect(conversationRequests.read(ROOT)).toBeNull();
    expect(turnNow()).toBeNull();
    expect(workRuns.activeTurn('folder-a')).toBeNull();
    expect(workCardHoldsSeat(workRuns.read())).toBe(false);
  });

  it('ends a turn whose panel had already read the request when it was cancelled', async () => {
    await turns.send(answer());
    const text = heldText();
    turns.cancel(KEY);
    const stop = vi.fn();
    panel = { busy: false, stop: null };
    await agentStarts(text);
    expect(stop).not.toHaveBeenCalled();
    panel = { busy: true, stop };
    keeperListeners.forEach((listener) => listener());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(turnNow()).toBeNull();
  });

  it('settles as unchanged once the panel has failed its own second attempt too', async () => {
    await turns.send(answer());
    turns.reportsOf(KEEP).onTurnEnded({ ended: 'failed', agentText: '' });
    expect(turnNow()!.phase).toBe('connecting');
    turns.reportsOf(KEEP).onTurnEnded({ ended: 'failed', agentText: '' });
    await vi.waitFor(() => expect(turnNow()).toMatchObject({ phase: 'settled', outcome: 'unchanged', undo: 'none' }));
    expect(released).toEqual([KEEP]);
  });
});

describe('while the agent writes', () => {
  it('shows its steps, its permission request and whether undo stands behind it', async () => {
    await turns.send(answer());
    const ends = await agentStarts();
    const { onTurnWorkChange, onTerminalToolObservation } = turns.reportsOf(KEEP);
    expect(turnNow()).toMatchObject({ phase: 'writing', undoable: null });
    onTurnWorkChange({ kind: 'writing', label: { kind: 'known', text: 'editNode' }, target: 'capabilities/refund.md', asking: false });
    expect(turnNow()).toMatchObject({ undoable: true, steps: [{ file: 'capabilities/refund.md', endedAt: null }] });
    onTurnWorkChange({ kind: 'writing', label: null, target: null, asking: true, request: { action: 'execute', target: 'ls', waitKey: 'w-1' } });
    expect(turnNow()).toMatchObject({ phase: 'asking', waitKey: 'w-1' });
    onTurnWorkChange(null);
    expect(turnNow()).toMatchObject({ phase: 'asking', waitKey: 'w-1' });
    onTerminalToolObservation(tool('t1', 'elements/fee.md'));
    expect(turnNow()!.steps.at(-1)).toMatchObject({ file: 'elements/fee.md', endedAt: expect.any(Number) });
    await ends();
  });

  it('leaves out a lookup of its own tools, while it runs and once it ended', async () => {
    await turns.send(answer());
    const ends = await agentStarts();
    const { onTurnWorkChange, onTerminalToolObservation } = turns.reportsOf(KEEP);
    onTurnWorkChange({ kind: 'reading', label: { kind: 'known', text: 'readNodes' }, target: 'capabilities/refund.md', asking: false });
    for (const target of [null, 'select:mcp__atlas-vault__get_concepts']) {
      onTurnWorkChange({ kind: 'searching', label: { kind: 'known', text: 'findTools' }, target, asking: false });
    }
    for (const title of ['ToolSearch', 'tool_search']) onTerminalToolObservation({ ...tool(title, 'x'), title, rawInput: { query: 'select:mcp__atlas-vault__get_concepts' } });
    // The step before it is over all the same.
    expect(turnNow()!.steps).toMatchObject([{ file: 'capabilities/refund.md', endedAt: expect.any(Number) }]);
    await ends();
  });

  it("stop presses the conversation's own Stop, once the panel has handed it over", async () => {
    await turns.send(answer());
    const ends = await agentStarts();
    const stop = vi.fn();
    panel = { busy: false, stop: null };
    turns.stop(KEY);
    expect(turnNow()!.phase).toBe('stopping');
    panel = { busy: true, stop };
    keeperListeners.forEach((listener) => listener());
    keeperListeners.forEach((listener) => listener());
    expect(stop).toHaveBeenCalledTimes(1);
    await ends([], 'cancelled');
    expect(turnNow()).toMatchObject({ phase: 'settled', outcome: 'unchanged' });
  });
});

describe('the result', () => {
  it.each([
    ['notWritten', { questions: [question('Who approves?')], passages: [] }],
    ['lost', { questions: [], passages: [] }],
    ['keptOpen', { questions: [question('Who approves?')], passages: [passage('The lead.', 'Who approves?')] }],
    ['written', { questions: [], passages: [passage('The lead approves.')] }],
  ])('is %s from the document alone, whatever the agent says', async (expected, after) => {
    await turns.send(answer());
    const ends = await agentStarts();
    disk.set('capabilities/refund', after);
    await ends([{ kind: 'agent', id: 'a', text: 'Done, I wrote it. ' }]);
    expect(turnNow()).toMatchObject({ phase: 'settled', outcome: expected, passage: after.passages[0] ?? null, said: 'Done, I wrote it.' });
  });

  it.each([
    ['refuses the read', () => read.mockRejectedValue(new Error('vault-root-not-granted'))],
    ['does not list the document', () => read.mockResolvedValue(null)],
  ])('has no outcome, rather than a lost answer, when the folder %s after the turn', async (_how, fail) => {
    vi.useFakeTimers();
    try {
      await turns.send(answer());
      const ends = await agentStarts();
      fail();
      const ended = ends();
      await vi.advanceTimersByTimeAsync(5_000);
      await ended;
      expect(turnNow()).toMatchObject({ phase: 'settled', outcome: null });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('undo', () => {
  async function written(statement: string, ...groups: string[]) {
    await turns.send(answer({ statement }));
    const ends = await agentStarts();
    agentWrites(...groups);
    await ends([tool(`t-${statement}`, 'capabilities/refund.md')]);
  }

  it('waits for the record of what the turn wrote, which closes after the turn ends', async () => {
    let scan = () => {};
    native.store.scanned = new Promise((resolve) => {
      scan = resolve;
    });
    await turns.send(answer());
    const ends = await agentStarts();
    agentWrites('mine');
    const ended = ends([tool('t', 'capabilities/refund.md')]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(turnNow()!.phase).not.toBe('settled');
    scan();
    await ended;
    expect(turnNow()!.phase).toBe('settled');
    await turns.undo(KEY);
    expect(native.store.undoCalls).toEqual(['mine']);
  });

  it("puts back this turn's writes alone, newest first and each by its id", async () => {
    disk.get('capabilities/refund')!.questions.push(question('How long?'));
    await written('How long?', 'first');
    await written('Who approves?', 'second-a', 'second-b');
    expect(turnNow()).toMatchObject({ undo: 'ready', undoable: true });
    expect(turnNow()!.undoFiles).toEqual(['second-a.md', 'shared.md', 'second-b.md']);
    await turns.undo(KEY);
    expect(native.store.undoCalls).toEqual(['second-b', 'second-a']);
    expect(turnNow()).toMatchObject({ phase: 'undone', undo: 'none', typed: 'The lead.' });
    expect(native.store.groups.get(SESSION)!.map((group) => [group.id, group.undone])).toEqual([['first', false], ['second-a', true], ['second-b', true]]);
    expect(turnNow(answerTurnKey(ROOT, 'capabilities/refund', 'How long?'))).toMatchObject({ phase: 'settled', undo: 'ready' });
  });

  it('says why a write was held back, and can be pressed again', async () => {
    await written('Who approves?', 'one', 'two');
    native.store.refuse.add('two');
    await turns.undo(KEY);
    expect(native.store.undoCalls).toEqual(['two', 'one']);
    expect(turnNow()).toMatchObject({ phase: 'settled', undo: { refused: 'laterWrite', file: 'a.md', some: true } });
    native.store.refuse.clear();
    await turns.undo(KEY);
    expect(turnNow()!.phase).toBe('undone');
  });

  it('takes back no page the turn made while the editor holds unsaved words for it', async () => {
    await written('Who approves?', 'one');
    native.store.groups.get(SESSION)![0]!.files[0]!.change = 'created';
    const release = holdEditorText(documentDraftScope(ROOT), 'one');
    await turns.undo(KEY);
    release();
    expect(turnNow()).toMatchObject({ phase: 'settled', undo: { refused: 'edited', file: 'one.md', some: false } });
  });

  it.each([
    ['held back', () => native.store.refuse.add('one'), { refused: 'laterWrite', file: 'a.md', some: true }],
    ['failed', () => native.store.broken.add('one'), { failed: expect.any(String), some: true }],
    ['no longer in the list', () => native.store.unlisted.add('one'), { failed: 'unknown-group', some: true }],
  ])('says the rest was put back when an earlier write is %s, and goes on with what is left', async (_how, stop, undo) => {
    await written('Who approves?', 'one', 'two');
    stop();
    await turns.undo(KEY);
    expect(turnNow()).toMatchObject({ phase: 'settled', undo });
    await turns.undo(KEY);
    expect(turnNow()).toMatchObject({ phase: 'settled', undo });
    native.store.refuse.clear();
    native.store.broken.clear();
    native.store.unlisted.clear();
    await turns.undo(KEY);
    expect(turnNow()!.phase).toBe('undone');
    expect(native.store.undoCalls).toEqual(['two', 'one', 'one', 'one']);
  });

  it("leaves out an earlier turn's record that closed only as this one began", async () => {
    native.store.unrecorded.add(SESSION);
    native.store.turn.set(SESSION, 1);
    await turns.send(answer());
    const ends = await agentStarts();
    native.store.groups.set(SESSION, [{ id: 'earlier', turn: 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [] }]);
    agentWrites('mine');
    await ends([tool('t', 'capabilities/refund.md')]);
    await turns.undo(KEY);
    expect(native.store.undoCalls).toEqual(['mine']);
  });

  it('offers none when nothing was written', async () => {
    await turns.send(answer());
    await (await agentStarts())();
    expect(turnNow()).toMatchObject({ phase: 'settled', undo: 'none', undoFiles: [] });
  });

  it("shows a turn undone from the conversation's own list", async () => {
    await written('Who approves?', 'one');
    native.store.groups.set(SESSION, native.store.groups.get(SESSION)!.map((group) => ({ ...group, undone: true })));
    await endOpenTurn(SESSION);
    const { announceUndoChanges } = await import('@/shared/lib/agent-undo');
    announceUndoChanges(SESSION);
    await vi.waitFor(() => expect(turnNow()!.phase).toBe('undone'));
  });
});

describe('a folder switched midway', () => {
  const switchFolder = () => {
    workRuns.leaveFolder('folder-b', 5);
    workRuns.enterFolderRoot('/other');
  };

  it('stops the turn, keeps its result for its own folder and draws no card in the other', async () => {
    await turns.send(answer());
    const ends = await agentStarts();
    const stop = vi.fn();
    panel = { busy: true, stop };
    switchFolder();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(workCardHoldsSeat(workRuns.read())).toBe(false);
    await ends([], 'cancelled');
    expect(workCardHoldsSeat(workRuns.read())).toBe(false);
    expect([...turns.read().values()].map((turn) => [turn.rootPath, turn.phase])).toEqual([[ROOT, 'settled']]);
  });

  it('cancels an answer the agent had not started', async () => {
    await turns.send(answer());
    switchFolder();
    expect(released).toEqual([KEEP]);
    expect(turns.read().size).toBe(0);
    expect(workCardHoldsSeat(workRuns.read())).toBe(false);
  });

  it('sends nothing when it happens while the document is read', async () => {
    read.mockImplementationOnce(async () => {
      switchFolder();
      return disk.get('capabilities/refund')!;
    });
    expect(await turns.send(answer())).toBe('gone');
    expect(held.size).toBe(0);
  });
});

it('forgets a result that was seen, never a turn under way', async () => {
  await turns.send(answer());
  turns.forget(KEY);
  expect(turnNow()).not.toBeNull();
  await (await agentStarts())();
  turns.forget(KEY);
  expect(turnNow()).toBeNull();
});
