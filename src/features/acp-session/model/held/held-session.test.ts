// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentStartInput, Card, Change, ConversationItem, ConversationShown, EndHow, EndKeeps, Phase, RequestAnswerInput, RowBody } from '@/shared/contract/conversations';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { invokeOf } from '@/tests/helpers/fake-operations';

import type { AcpTurnCompletion } from '../turns/acp-turn';
import { createHeldSession, type HeldSessionOptions } from './held-session';

const native = vi.hoisted(() => ({ invoke: vi.fn(), leftRunning: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke, isTauri: () => false,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({ prepareAcpAdapter: () => Promise.resolve('ready') }));
vi.mock('@/shared/lib/work-status/agent-left-running', () => ({ agentLeftRunning: native.leftRunning }));

const FOLDER = '/work/atlas';
const PROGRAM = { session: 'acp-1-42', pid: 42 };

const present = (): ConversationShown => ({
  view: {
    session: null, phase: { kind: 'at-rest' }, lastTurn: null, rows: [], cards: [], plan: null, commands: [],
    offers: { models: [], modes: [], uncheckedModes: [], unnamedModes: 0 }, model: null, mode: null,
    usage: { context: null, cost: null, limits: { fiveHours: null, week: null } }, waitsFor: { count: 0, commands: [] }, past: { kind: 'not-asked' },
  },
  program: null, notStarted: null, notWritten: null, notice: null, beside: [], remembered: [], keptModel: null,
});

const refusedWith = <Code extends string>(code: Code) => ({ kind: 'not-done' as const, failure: { code, class: 'changed' as const, retry: { kind: 'never' as const } } });

/** The app, as far as one conversation goes. */
class App {
  started: AgentStartInput[] = [];
  ended: Array<[string, EndKeeps]> = [];
  ways: EndHow[] = [];
  /** Whether the agent ends when it is asked to. */
  listens = true;
  /** Nobody can tell that it ended, even when it was ended at once. */
  runsOn = false;
  /** A start came between the offer of an end and its press, and gave the conversation another agent. */
  startsBeforeTheEnd = false;
  prompts: string[] = [];
  answers: RequestAnswerInput[] = [];
  stopped: number[] = [];
  startsWith: ConversationShown = { ...present(), program: PROGRAM };
  onPrompt: (text: string) => void = (text) => this.works(text);
  answersWith: 'done' | 'request-not-undoable' = 'done';
  startEnds: 'done' | 'unknown' | 'agent-still-runs' = 'done';
  promptEnds: 'done' | 'prompt-not-open' = 'done';
  /** When the app tells that the agent rests, for a request that is refused because it does. */
  tellsRest: 'never' | 'before-the-refusal' | 'after-the-refusal' = 'never';
  private tell: ((item: ConversationItem) => void) | null = null;
  /** The app's name for a turn it did not tell of yet. */
  turnTaken: number | null = null;
  streamRefused = false;
  private row = 0;
  private turn = 0;

  constructor() {
    let ending: [string, EndKeeps] = ['', 'nothing'];
    let way: EndHow = 'asked';
    let asked: RequestAnswerInput;
    let text = '';
    native.invoke.mockImplementation(invokeOf({
      agents_asking: () => null,
      agent_conversations: () => [],
      agent_turn_stop: ({ turn }) => (this.stopped.push(turn), null),
      agent_start: {
        offer: (input) => (this.started.push(input), { shown: { conversation: input.conversation ?? `talk-${this.started.length}` } }),
        press: () => {
          if (this.startEnds === 'unknown') return [{ kind: 'unknown' }];
          if (this.startEnds !== 'done') return [refusedWith(this.startEnds)];
          this.tell?.({ kind: 'program', program: PROGRAM });
          return [{ kind: 'done', did: null }];
        },
      },
      agent_end: {
        offer: ({ conversation, keeps, how }) => ((ending = [conversation, keeps]), (way = how), { shown: null }),
        press: () => {
          this.ways.push(way);
          if (this.startsBeforeTheEnd) {
            this.startsBeforeTheEnd = false;
            return [refusedWith('target-changed')];
          }
          if (this.runsOn || (way === 'asked' && !this.listens)) return [{ kind: 'unknown' }];
          this.ended.push(ending);
          this.phase({ kind: 'at-rest' });
          return [{ kind: 'done', did: null }];
        },
      },
      agent_prompt: {
        offer: (input) => ((text = input.text), { shown: null }),
        press: () => {
          if (this.promptEnds !== 'done') {
            if (this.tellsRest === 'before-the-refusal') this.phase({ kind: 'at-rest' });
            if (this.tellsRest === 'after-the-refusal') setTimeout(() => this.phase({ kind: 'at-rest' }), 0);
            return [refusedWith(this.promptEnds)];
          }
          this.prompts.push(text);
          this.onPrompt(text);
          return [{ kind: 'done', did: { turn: this.turnTaken ?? this.turn } }];
        },
      },
      request_answer: {
        offer: (input) => ((asked = input), { shown: null }),
        press: () => {
          if (this.answersWith !== 'done') return [refusedWith(this.answersWith)];
          this.answers.push(asked);
          this.changed({ kind: 'card-closed', card: asked.card, how: asked.option === 'allow' ? 'allowed' : 'refused' });
          return [{ kind: 'done', did: null }];
        },
      },
      agent_conversation: {
        open: (_, { snapshot, item }) => {
          if (this.streamRefused) throw { code: 'atlas-defect', class: 'defect', retry: { kind: 'never' } };
          snapshot(structuredClone(this.startsWith));
          this.tell = item;
        },
      },
    }));
  }

  changed(change: Change) {
    this.tell?.({ kind: 'changed', change });
  }
  phase(phase: Phase) {
    this.changed({ kind: 'phase', phase });
  }
  says(body: RowBody) {
    this.row += 1;
    this.changed({ kind: 'row', change: { kind: 'added', row: { id: this.row, body } } });
    return this.row;
  }
  opens(session = 'S1') {
    this.changed({ kind: 'session', session });
    this.phase({ kind: 'ready' });
  }
  works(text: string) {
    this.turn += 1;
    this.says({ kind: 'person', request: { text, shown: null, author: 'person' } });
    this.phase({ kind: 'working', turn: this.turn, stage: 'answering' });
  }
  rests() {
    this.changed({ kind: 'last-turn', outcome: { kind: 'completed' } });
    this.phase({ kind: 'ready' });
  }
}

const card = (over: Partial<Card> = {}): Card => ({
  id: 7, turn: 1, call: 'c1',
  request: { sessionId: 'S1', toolCall: { toolCallId: 'c1', title: 'Write a note' }, options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] },
  arguments: { slug: 'capabilities/x' }, files: [], allowing: ['allow'], subject: { target: 'x', concept: null }, does: 'writes', because: { kind: 'permission' }, toldTool: null, ...over,
});

const wishes = (over: Partial<HeldSessionOptions> = {}): HeldSessionOptions => ({
  runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: FOLDER, locale: 'en', systemPromptAppendix: null, resumeLatest: false, resumeFirst: null,
  mcpServers: [{ name: 'atlas-vault', command: '/atlas', args: ['mcp'], env: [{ name: 'OATLAS_VAULT', value: FOLDER }] }],
  approvalSettleMs: 0, onWorkReceipt: undefined, onTurnStarted: undefined, captureTaskBaseline: undefined, turnReadOnly: undefined, turnOutlivesScreen: undefined,
  standsApart: false, putAway: false, onWorkEnded: undefined, folderHeld: false, ...over,
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A session whose conversation is open. */
async function opened(over: Partial<HeldSessionOptions> = {}) {
  const session = createHeldSession(wishes(over));
  await session.start();
  await settled();
  app.opens();
  expect(session.read().status).toBe('ready');
  return session;
}

type Session = ReturnType<typeof createHeldSession>;
let app: App;
beforeEach(() => {
  native.invoke.mockReset();
  native.leftRunning.mockReset().mockResolvedValue(false);
  localStorage.clear();
  app = new App();
});
afterEach(() => vi.useRealTimers());

describe('a conversation the app holds', () => {
  it('starts one with what the screen asks for and draws what is said', async () => {
    const session = createHeldSession(wishes({ resumeLatest: true, resumeFirst: 'S0' }));
    const starting = session.start();
    void session.start();
    expect(session.read().status).toBe('starting');
    await starting;
    await settled();
    app.opens();
    expect(app.started).toHaveLength(1);
    expect(app.started[0]).toMatchObject({
      conversation: null, window: 'main', runtime: 'claude-acp', vaultPath: FOLDER, atlasServer: 'atlas-vault', hasAtlasServer: false,
      resume: { kind: 'latest', first: 'S0' }, servers: [{ kind: 'stdio', env: [{ kind: 'stated', name: 'OATLAS_VAULT', value: FOLDER }] }],
    });
    app.says({ kind: 'agent', text: 'Hello.' });
    expect(session.read()).toMatchObject({ status: 'ready', sessionId: 'S1', agentPid: 42, events: [{ kind: 'agent', text: 'Hello.' }] });
  });

  it('draws a request at once under the name its watcher was told, and tells the watcher how it ended', async () => {
    const completions: AcpTurnCompletion[] = [];
    let named = '';
    const session = await opened({ onTurnStarted: ({ userEventId }) => ((named = userEventId), (turn) => void completions.push(turn)) });
    const sent = session.send('Go.');
    expect(session.read()).toMatchObject({ status: 'thinking', events: [{ kind: 'user', text: 'Go.', fromPerson: true }] });
    expect(await sent).toBe(true);
    expect(session.read().events).toHaveLength(1);
    expect(session.read().events[0]!.id).toBe(named);
    app.says({ kind: 'agent', text: 'Done.' });
    app.rests();
    expect(completions).toMatchObject([{ outcome: 'completed', stopReason: 'end_turn', userEventId: named, events: [{ kind: 'user' }, { kind: 'agent', text: 'Done.' }] }]);
    expect(session.read().status).toBe('ready');
  });

  it('hands whoever watches a turn the whole of an answer its row keeps only a preview of', async () => {
    const watched: AcpTurnCompletion[] = [];
    const session = await opened({ onTurnStarted: () => (turn) => void watched.push(turn) });
    await session.send('Read it all.');
    const rows = [{ slug: 'domains/x', frontmatter: { title: 'X' }, body: 'x'.repeat(70_000), bodyInfo: { mode: 'full', truncated: false, returnedChars: 70_000 } }];
    const output = [{ type: 'text', text: JSON.stringify({ concepts: rows }) }];
    app.says({ kind: 'call', call: { call: 'c1', title: 'mcp__atlas-vault__get_concepts', kind: 'other', state: { kind: 'completed' }, input: { body: 'full' }, files: [], output: { kind: 'preview', letters: 70_200, hash: 'a.b', found: null }, told: 'live' } });
    app.changed({ kind: 'large-answer', call: 'c1', output });
    app.rests();
    const call = watched[0]!.events.find((event) => event.kind === 'tool');
    expect(call).toMatchObject({ outputEvidence: { fullBody: [{ slug: 'domains/x' }] } });
    expect(session.read().events.some((event) => event.kind === 'tool' && event.outputEvidence)).toBe(false);
  });

  it('sends nothing twice, nothing while it starts, and nothing whose start was stopped', async () => {
    let captured: () => void = () => {};
    const session = await opened({ captureTaskBaseline: () => new Promise((resolve) => { captured = () => resolve(null as never); }) });
    const sent = session.send('Go.');
    expect(await session.send('Again.')).toBe(false);
    session.stopTurn();
    captured();
    expect(await sent).toBe(false);
    expect(app.prompts).toEqual([]);
    expect(session.read()).toMatchObject({ status: 'ready', error: null, events: [{ kind: 'user', text: 'Go.' }], turnStopping: false });
  });

  it('keeps the words of a request the app refused, and says why until the next one goes', async () => {
    const session = await opened();
    app.promptEnds = 'prompt-not-open';
    expect(await session.send('What breaks?')).toBe(false);
    expect(session.read(), 'the box is empty by now: these words are nowhere else').toMatchObject({ status: 'error', error: 'prompt-not-open', events: [{ kind: 'user', text: 'What breaks?', fromPerson: true }] });
    app.promptEnds = 'done';
    expect(await session.send('What breaks?')).toBe(true);
    expect(session.read()).toMatchObject({ status: 'thinking', error: null, events: [{ kind: 'user' }] });
    expect(session.read().events).toHaveLength(1);
  });

  describe.each(['before-the-refusal', 'after-the-refusal'] as const)('a request refused because its agent rests, told %s', (tellsRest) => {
    it('goes back to whoever wrote it, and goes out once when the agent is back', async () => {
      const session = await opened();
      await session.send('First.');
      app.rests();
      Object.assign(app, { promptEnds: 'prompt-not-open', tellsRest });
      const giveBack = vi.fn();
      expect(await session.send('What breaks?', undefined, undefined, () => true, giveBack)).toBe(false);
      expect(giveBack).toHaveBeenCalledOnce();
      const waits = { resting: true, error: null, events: [{ kind: 'user', text: 'First.' }] };
      expect(session.read(), 'its writer has the words, so no row says that they went').toMatchObject(waits);
      await settled();
      expect(session.read()).toMatchObject({ ...waits, status: 'idle' });
      app.promptEnds = 'done';
      await session.reopen();
      app.phase({ kind: 'starting' });
      app.opens();
      expect(await session.send('What breaks?', undefined, undefined, () => true, giveBack)).toBe(true);
      expect(giveBack).toHaveBeenCalledOnce();
      expect(app.prompts).toEqual(['First.', 'What breaks?']);
      expect(session.read().events).toMatchObject([{ text: 'First.' }, { text: 'What breaks?' }]);
    });

    it('stays in the transcript with why it did not go, where nobody takes it back', async () => {
      const session = await opened();
      Object.assign(app, { promptEnds: 'prompt-not-open', tellsRest });
      expect(await session.send('What breaks?')).toBe(false);
      await settled();
      expect(session.read()).toMatchObject({ status: 'error', resting: false, error: 'prompt-not-open', events: [{ kind: 'user', text: 'What breaks?' }] });
    });
  });

  it('does not say that it rests while a request is on its way, so no second one starts the agent again', async () => {
    let captured: () => void = () => {};
    const session = await opened({ captureTaskBaseline: () => new Promise((resolve) => { captured = () => resolve(null as never); }) });
    app.promptEnds = 'prompt-not-open';
    const giveBack = vi.fn();
    const sent = session.send('What breaks?', undefined, undefined, () => true, giveBack);
    app.phase({ kind: 'at-rest' });
    expect(session.read()).toMatchObject({ status: 'thinking', resting: false });
    captured();
    expect(await sent).toBe(false);
    expect(giveBack).toHaveBeenCalledOnce();
    expect(session.read()).toMatchObject({ status: 'idle', resting: true, events: [] });
  });

  it('keeps the words of a request that was on its way when the agent was stopped', async () => {
    const session = await opened({ captureTaskBaseline: () => new Promise(() => {}) });
    void session.send('What breaks?');
    await session.stop();
    expect(session.read()).toMatchObject({ status: 'idle', events: [{ kind: 'user', text: 'What breaks?' }] });
  });

  it('stops the turn the person saw', async () => {
    const session = await opened();
    await session.send('Go.');
    session.stopTurn();
    session.stopTurn();
    expect(app.stopped).toEqual([1]);
    expect(session.read().turnStopping).toBe(true);
  });

  it('stops a turn at the agent once its name is told, by the answer or by the stream', async () => {
    const session = await opened();
    app.turnTaken = 1;
    app.onPrompt = () => {};
    const sent = session.send('Go.');
    await vi.waitFor(() => expect(app.prompts).toHaveLength(1));
    session.stopTurn();
    await sent;
    expect(app.stopped).toEqual([1]);
    app.works('Go.');
    expect(app.stopped).toEqual([1]);
    expect(session.read().turnStopping).toBe(true);
  });

  it('stops the turn at once when the person stops the agent, before it is known what else runs', async () => {
    const session = await opened();
    await session.send('Go.');
    let tell: (running: boolean) => void = () => {};
    native.leftRunning.mockImplementation(() => new Promise((resolve) => { tell = resolve; }));
    const stopping = session.stop();
    await settled();
    expect([app.stopped, app.ended]).toEqual([[1], []]);
    tell(false);
    await stopping;
    expect(app.ended).toEqual([['talk-1', 'nothing']]);
  });

  it('ends what it can no longer read or cannot tell the start of, before it starts another', async () => {
    const session = createHeldSession(wishes());
    app.streamRefused = true;
    await session.start();
    await vi.waitFor(() => expect(app.ended).toEqual([['talk-1', 'nothing']]));
    expect(session.read()).toMatchObject({ status: 'error', error: 'atlas-defect' });
    app.streamRefused = false;
    app.startEnds = 'unknown';
    await session.retry();
    expect(session.read()).toMatchObject({ status: 'error', error: 'agent-start-unknown' });
    await vi.waitFor(() => expect(app.ended.map(([conversation]) => conversation)).toEqual(['talk-1', 'talk-2']));
  });

  it('rests on another conversation while the folder is taken', async () => {
    const options = wishes();
    const session = createHeldSession(options);
    await session.start();
    await settled();
    app.opens();
    session.wish({ ...options, folderHeld: true });
    await session.switchSession('S9');
    expect([session.read().status, app.started.length]).toEqual(['idle', 1]);
  });

  it('forgets what an earlier program said of its mode once another runs', async () => {
    const session = await opened();
    app.says({ kind: 'remark', remark: { kind: 'holder', says: { kind: 'gate-off' } } } as never);
    await session.send('Go.');
    app.rests();
    app.changed({ kind: 'offers', offers: { models: [], modes: [{ id: 'default', name: 'Default' }], uncheckedModes: [], unnamedModes: 0 } } as never);
    app.changed({ kind: 'mode', mode: 'default' });
    await session.reopen();
    app.opens();
    expect(await session.sendInvestigation('Look.', { runtimeId: 'claude-acp', revalidate: async () => true } as never)).toBe(true);
  });

  it('shows a card with what was judged, answers it once, and keeps the record of the write', async () => {
    const kept: AcpWorkReceipt[] = [];
    const session = await opened({ onWorkReceipt: (receipt) => kept.push(receipt) });
    await session.send('Go.');
    app.changed({ kind: 'card-opened', card: card({ toldTool: { server: 'atlas-vault', tool: 'patch_concept' } }) });
    const { pending } = session.read();
    expect(pending!.request).toMatchObject({ reviewKind: 'ontology-write', toolName: 'mcp__atlas-vault__patch_concept', rawInput: { slug: 'capabilities/x' }, requestId: 7 });
    pending!.resolve('allow');
    pending!.resolve('no');
    expect(session.read()).toMatchObject({ pending: null, approvedOntologyWrite: { toolCallId: 'c1' } });
    await settled();
    expect(app.answers).toMatchObject([{ card: 7, option: 'allow', allowsLaterRemovals: false }]);
    app.says({ kind: 'call', call: { call: 'c1', title: 'x', kind: 'other', state: { kind: 'completed' }, input: null, files: [], output: null, told: 'live' } });
    expect(kept.map(({ decision, result }) => [decision, result])).toEqual([['allowed', 'pending'], ['allowed', 'completed']]);
    expect(session.read().approvedOntologyWrite).toBeNull();
  });

  it('keeps the record of each write to the map that applied without a card, and marks it there', async () => {
    const kept: AcpWorkReceipt[] = [];
    const session = await opened({ onWorkReceipt: (receipt) => kept.push(receipt) });
    await session.send('Go.');
    const ofTheMap = { server: 'atlas-vault', tool: 'patch_concept' };
    app.changed({ kind: 'applied-unasked', question: card({ toldTool: ofTheMap }) });
    expect(session.read()).toMatchObject({ pending: null, approvedOntologyWrite: { toolCallId: 'c1', rawInput: { slug: 'capabilities/x' } } });
    app.changed({ kind: 'applied-unasked', question: card({ id: 8, call: 'c2', request: { ...card().request as object, toolCall: { toolCallId: 'c2', title: 'Write a file' } } }) });
    app.changed({ kind: 'applied-unasked', question: card({ id: 9, call: 'c3', toldTool: ofTheMap, request: { ...card().request as object, toolCall: { toolCallId: 'c3', title: 'Write a note' } } }) });
    app.says({ kind: 'call', call: { call: 'c1', title: 'x', kind: 'other', state: { kind: 'completed' }, input: null, files: [], output: null, told: 'live' } });
    app.says({ kind: 'call', call: { call: 'c3', title: 'x', kind: 'other', state: { kind: 'failed' }, input: null, files: [], output: null, told: 'live' } });
    expect(kept.map(({ origin, result }) => [origin?.toolCallId, result])).toEqual([['c1', 'pending'], ['c3', 'pending'], ['c1', 'completed'], ['c3', 'failed']]);
    expect(kept.every(({ decision, appliedWithoutReview, request }) => decision === 'allowed' && appliedWithoutReview === true && request === 'Go.')).toBe(true);
    expect(session.read().approvedOntologyWrite).toBeNull();
  });

  it('brings a card back whose answer the app did not take', async () => {
    const session = await opened();
    await session.send('Go.');
    app.changed({ kind: 'card-opened', card: card() });
    app.answersWith = 'request-not-undoable';
    session.read().pending!.resolve('allow');
    expect(session.read().pending).toBeNull();
    await settled();
    expect(session.read().pending?.request.requestId).toBe(7);
  });

  it('asks again and says so when an answer was lost, and records a refusal only once the app took it', async () => {
    const receipts: AcpWorkReceipt[] = [];
    const session = await opened({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    await session.send('Go.');
    app.changed({ kind: 'card-opened', card: card({ toldTool: { server: 'atlas-vault', tool: 'patch_concept' } }) });
    app.answersWith = 'request-not-undoable';
    session.read().pending!.resolve('no');
    await settled();
    expect(session.read().pending).toMatchObject({ lostAnswers: 1 });
    expect(receipts).toEqual([]);
    app.answersWith = 'done';
    session.read().pending!.resolve('no');
    await settled();
    expect(receipts.map(({ decision }) => decision)).toEqual(['rejected']);
  });

  it('allows the rest of a turn by the option that allows once', async () => {
    const session = await opened();
    await session.send('Go.');
    const options = [{ optionId: 'always', kind: 'allow_always' }, { optionId: 'allow', kind: 'allow_once' }];
    app.changed({ kind: 'card-opened', card: card({ because: { kind: 'removals', concepts: ['a', 'b'] }, allowing: ['always', 'allow'], request: { ...card().request as object, options } }) });
    session.read().pending!.removals!.allowRest();
    await settled();
    expect(app.answers).toMatchObject([{ option: 'allow', allowsLaterRemovals: true }]);
  });

  it('ends the record of a write that was allowed just before the screen went', async () => {
    const receipts: AcpWorkReceipt[] = [];
    const session = await opened({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    await session.send('Go.');
    app.changed({ kind: 'card-opened', card: card({ toldTool: { server: 'atlas-vault', tool: 'patch_concept' } }) });
    session.read().pending!.resolve('allow');
    session.dispose();
    await settled();
    expect(app.answers).toHaveLength(1);
    expect(receipts.map(({ result }) => result)).toEqual(['pending', 'cancelled']);
  });

  it('refuses without an option of the program', async () => {
    const session = await opened();
    await session.send('Go.');
    app.changed({ kind: 'card-opened', card: card({ request: { options: [{ optionId: 'allow', kind: 'allow_once' }] } }) });
    session.read().pending!.resolve(null);
    await settled();
    expect(app.answers).toMatchObject([{ card: 7, option: null }]);
  });

  it('tells once an error the agent also says itself, and rests on what was said after its program ended', async () => {
    const session = await opened();
    await session.send('Go.');
    app.says({ kind: 'agent', text: 'Failed to authenticate now' });
    app.changed({ kind: 'last-turn', outcome: { kind: 'failed', trouble: { kind: 'timed-out' } } });
    app.phase({ kind: 'failed', trouble: { kind: 'refused', error: { message: 'Failed to authenticate now' } } });
    expect(session.read()).toMatchObject({ status: 'error', error: '{"message":"Failed to authenticate now"}', events: [{ kind: 'user' }] });
    app.phase({ kind: 'at-rest' });
    expect(session.read()).toMatchObject({ resting: true, agentPid: null, sessionId: 'S1', events: [{ kind: 'user' }] });
  });

  it('begins the same conversation again on the rows it has', async () => {
    const session = await opened();
    await session.send('Go.');
    app.rests();
    await session.reopen();
    expect(app.ended).toEqual([['talk-1', 'what-was-said']]);
    expect(app.started[1]).toMatchObject({ conversation: 'talk-1', resume: { kind: 'session', session: 'S1' } });
    expect(session.read()).toMatchObject({ status: 'starting', events: [{ kind: 'user' }] });
    app.phase({ kind: 'starting' });
    app.opens();
    expect(session.read().status).toBe('ready');
  });

  it('says that it rests from the moment its agent is asked to, so a request waits for the next one', async () => {
    app.listens = false;
    const session = await opened();
    await session.send('Go.');
    app.rests();
    const resting = session.restUnasked(false);
    expect(session.read().resting, 'the app refuses what is sent now, and its words would be lost').toBe(true);
    await resting;
  });

  it('opens another conversation, or a blank one, and lets go of this one', async () => {
    const session = await opened();
    await session.send('Go.');
    app.rests();
    await session.switchSession('S9');
    expect(app.ended).toEqual([['talk-1', 'nothing']]);
    expect(app.started[1]).toMatchObject({ conversation: null, resume: { kind: 'session', session: 'S9' } });
    expect(session.read().events).toEqual([]);
    await session.switchSession(null);
    expect(app.started[2]).toMatchObject({ resume: { kind: 'new' } });
  });

  it('ends a program that was started for a screen that is gone', async () => {
    const session = createHeldSession(wishes());
    const starting = session.start();
    await settled();
    session.dispose();
    await starting;
    await settled();
    expect(app.started.length).toBe(app.ended.length);
  });

  it('says why nothing started', async () => {
    app.startsWith = { ...present(), notStarted: 'sign-in-needed' };
    const session = createHeldSession(wishes());
    await session.start();
    await settled();
    expect(session.read()).toMatchObject({ status: 'error', error: 'sign-in-needed', resting: false });
  });

  it('keeps what was said, with no call still running, once it is stopped', async () => {
    const ended = vi.fn();
    native.leftRunning.mockResolvedValue(true);
    const session = await opened({ onWorkEnded: ended });
    await session.send('Go.');
    app.says({ kind: 'call', call: { call: 'c1', title: 'sleep 60', kind: 'execute', state: { kind: 'in-progress' }, input: { command: 'sleep 60' }, files: [], output: null, told: 'live' } });
    await session.stop();
    expect(session.read()).toMatchObject({ status: 'idle', events: [{ kind: 'user' }, { kind: 'tool', status: 'interrupted' }] });
    expect(ended).toHaveBeenCalledWith(true);
  });

  it.each([[true, ['asked']], [false, ['asked', 'at-once']]] as const)('asks the agent to end first, and at once only where it goes on (listens: %s)', async (listens, ways) => {
    app.listens = listens;
    const session = await opened();
    await session.stop();
    expect(app.ways).toEqual(ways);
    expect(app.ended).toEqual([['talk-1', 'nothing']]);
  });

  it.each([
    ['the screen goes', (session: Session) => session.dispose()],
    ['the chat was idle', (session: Session) => session.restUnasked(false)],
  ])('forces no end that nobody pressed: %s', async (_, goes) => {
    app.listens = false;
    const session = await opened();
    await goes(session);
    await settled();
    expect(app.ways, '[R-LIFE-8] ended at once, though nobody pressed End').toEqual(['asked']);
  });

  it.each([
    ['stopped', (session: Session) => session.stop().then(() => session.start())],
    ['left for another conversation', (session: Session) => session.switchSession('S9')],
    ['begun again', (session: Session) => session.reopen()],
  ])('starts nothing beside an agent that did not end, says so, and ends it first when the person tries again: %s', async (_, goes) => {
    const session = await opened();
    app.works('Go.');
    app.rests();
    app.runsOn = true;
    await goes(session);
    expect(app.started, 'a second agent beside the one that still runs').toHaveLength(1);
    expect(session.read()).toMatchObject({ status: 'error', error: 'agent-still-runs', resting: false });
    await session.retry();
    expect(app.started).toHaveLength(1);
    expect(session.read().error).toBe('agent-still-runs');
    app.runsOn = false;
    await session.retry();
    expect(app.ended).toHaveLength(1);
    expect(app.started).toHaveLength(2);
  });

  it('says so where the app itself could not see the last agent gone, and asks again only for the person', async () => {
    const session = await opened();
    app.works('Go.');
    app.changed({ kind: 'last-turn', outcome: { kind: 'stopped' } });
    app.phase({ kind: 'at-rest' });
    app.startEnds = 'agent-still-runs';
    await session.reopen();
    await settled();
    expect(session.read()).toMatchObject({ status: 'error', error: 'agent-still-runs', resting: false });
    expect(app.started).toHaveLength(2);

    app.startEnds = 'done';
    await session.retry();
    app.opens();
    expect(session.read()).toMatchObject({ status: 'ready', error: null, events: [{ kind: 'user', text: 'Go.' }] });
    expect(app.started[2]).toMatchObject({ conversation: 'talk-1' });
  });

  it('ends the agent that a start gave the chat while Stop waited, and starts again when asked', async () => {
    const session = await opened();
    app.startsBeforeTheEnd = true;
    await session.stop();
    expect(app.ways).toEqual(['asked', 'asked']);
    expect(app.ended).toEqual([['talk-1', 'nothing']]);
    expect(session.read()).toMatchObject({ status: 'idle', error: null });
    await session.start();
    expect(app.started).toHaveLength(2);
  });

  it('says at once that a stopped agent did not end', async () => {
    const session = await opened();
    app.runsOn = true;
    await session.stop();
    expect(session.read()).toMatchObject({ status: 'error', error: 'agent-still-runs' });
  });

  it('starts again after an agent that ended by itself, though its end was not known', async () => {
    const session = await opened();
    app.works('Go.');
    app.rests();
    app.runsOn = true;
    await session.reopen();
    app.phase({ kind: 'at-rest' });
    await session.retry();
    expect(app.started).toHaveLength(2);
  });

  it('forces no end of a chat it cannot read', async () => {
    app.listens = false;
    app.streamRefused = true;
    await createHeldSession(wishes()).start();
    await vi.waitFor(() => expect(app.ways).toContain('asked'));
    await settled();
    expect(app.ways).toEqual(['asked']);
  });

  it('forces the end of a chat at rest once the person sends to it', async () => {
    app.listens = false;
    const session = await opened();
    app.works('Go.');
    app.rests();
    await session.restUnasked(false);
    await session.reopen();
    expect(app.ways).toEqual(['asked', 'asked', 'at-once']);
    expect(app.started[1]).toMatchObject({ conversation: 'talk-1' });
  });

  it('follows a turn the agent begins by itself', async () => {
    const session = await opened({ turnReadOnly: () => true });
    await session.send('Go.');
    app.rests();
    app.phase({ kind: 'working', turn: 2, stage: 'answering' });
    expect(session.read()).toMatchObject({ status: 'thinking', activeTurnReadOnly: true, activeTurnOutlivesScreen: true });
    expect(await session.send('More.')).toBe(false);
    app.rests();
    expect(session.read()).toMatchObject({ status: 'ready', activeTurnReadOnly: false });
  });

  it('draws text that joins a row together with what follows it', async () => {
    const session = await opened();
    vi.useFakeTimers();
    const row = app.says({ kind: 'agent', text: 'a' });
    const drawn = vi.fn();
    session.subscribe(drawn);
    for (const text of ['b', 'c', 'd']) app.changed({ kind: 'row', change: { kind: 'joined', row, text } });
    expect(drawn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60);
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(session.read().events).toMatchObject([{ text: 'abcd' }]);
  });
});
