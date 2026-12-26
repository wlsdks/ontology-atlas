import { act, cleanup, renderHook } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HostedVerdict } from '@/shared/contract/acp';
import type { TalkView, Wanted } from '@/shared/contract/task-asks';
import { did as stepOf, lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';
import { waitFor } from '@/tests/helpers/wait-for';

const undo = vi.hoisted(() => ({ ready: true, order: [] as string[], begins: 0, copy: null as Promise<void> | null }));
const rule = vi.hoisted(() => ({ verdict: { kind: 'asks' } as unknown, asked: [] as unknown[] }));
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/agent-undo')>(),
  isUndoReady: () => undo.ready,
  isAgentUndoAvailable: () => true,
  isTrackedByUndo: async () => true,
  beginUndoTurn: async () => {
    undo.begins += 1;
    await undo.copy;
    undo.order.push('copy');
    return undo.ready ? { ready: true, turnId: 'undo-1' } : { ready: false, reason: 'vault-too-large' };
  },
  setAsideOthersChanges: async () => { undo.order.push('set-aside'); },
  endUndoTurn: async () => {}, noteUndoToolStarted: () => {}, noteUndoToolSettled: () => {}, closeUndoGroup: async () => {},
}));
vi.mock('@tauri-apps/api/core', async (importOriginal) => {
  const { invokeOf } = await import('@/tests/helpers/fake-operations');
  return {
    ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
    invoke: invokeOf({
      agent_request_verdict: (input) => {
        rule.asked.push(input);
        return rule.verdict as HostedVerdict;
      },
    }),
  };
});
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import type { UseAcpSessionOptions } from '../use-acp-session';
import { ALLOW_ONCE } from './ask-of-talk';
import { CANNOT_GO_ON } from './talk-contract';
import { LONG_UNHEARD_MS, TURN_STOP_GRACE_MS, useTalkSession } from './use-talk-session';

const ROOT = '/work/lamps';
const APPLIES: HostedVerdict = { kind: 'applies', target: 'notes/a.md', removes: null };
const write = (file = 'notes/a.md'): Wanted => ({ kind: 'write', file, text: 'one', others: [] });
type Rows = ReturnType<typeof useTalkSession>['events'];

async function panel(options: Partial<UseAcpSessionOptions> = {}) {
  const talk = standinTalk();
  const props = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, ...options } as UseAcpSessionOptions;
  const hook = renderHook(() => useTalkSession(props, talk.wire));
  await act(async () => hook.result.current.start());
  return { talk, hook, now: () => hook.result.current };
}

/** The first message: it opens the terminal, and its turn begins. */
async function working(options: Partial<UseAcpSessionOptions> = {}, text = 'Write it down') {
  const shown = await panel(options);
  let sent!: Promise<boolean>;
  await act(async () => { sent = shown.now().send(text); });
  await waitFor(() => expect(shown.now().talk.terminal).toBe('terminal-1'));
  await act(async () => shown.talk.begin(text, 'at-the-start'));
  return { ...shown, sent };
}
/** A conversation whose turn is over and whose terminal ended. */
async function ended() {
  const shown = await working();
  await act(async () => { shown.talk.finish(); await shown.sent; shown.talk.tell({ kind: 'stands', stands: 'ended' }); });
  await waitFor(() => expect(shown.now().isUp).toBe(false));
  return shown;
}
const asks = (talk: StandinTalk, id: string, what: Wanted, patch?: Parameters<StandinTalk['ask']>[2]) => act(async () => { talk.ask(id, what, patch); });
const notices = (events: Rows) => events.flatMap((event) => (event.kind === 'notice' ? [event.text] : []));
const users = (events: Rows) => events.filter(({ kind }) => kind === 'user');

beforeEach(() => {
  Object.assign(undo, { ready: true, order: [], begins: 0, copy: null });
  Object.assign(rule, { verdict: { kind: 'asks' }, asked: [] });
  writeAskBeforeEveryWrite(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a conversation over the talk', () => {
  it('starts nothing until the first message, which opens the terminal with it', async () => {
    const { talk, now } = await panel();
    expect(now().status).toBe('ready');
    expect(talk.did.opened).toHaveLength(0);
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Hello'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-1'));
    expect(talk.did.opened[0]).toMatchObject({ folder: ROOT, conversation: { kind: 'new' }, message: 'Hello', mode: 'asks', run: { kind: 'asks' } });
    await act(async () => {
      talk.begin('Hello', 'at-the-start');
      talk.add('w1', saidOf('Hi'));
      talk.tell({ kind: 'grew', id: 'w1', text: ' there' });
    });
    expect(now().status).toBe('thinking');
    await act(async () => { talk.finish(); await sent; });
    expect(await sent).toBe(true);
    expect(now().status).toBe('ready');
    expect(now().events.map((event) => [event.kind, 'text' in event ? event.text : ''])).toEqual([['user', 'Hello'], ['agent', 'Hi there']]);
  });

  it('is ready where the panel was taken away and put back before the end of the last one was over', async () => {
    const talk = standinTalk();
    const { result } = renderHook(() => {
      const session = useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT } as UseAcpSessionOptions, talk.wire);
      const { start } = session;
      useEffect(() => void start(), [start]);
      return session;
    }, { reactStrictMode: true });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    // What the end of the first one leaves to do is done by now.
    await act(async () => {});
    expect(result.current.status).toBe('ready');
  });

  it('sends the second message to the same terminal, and draws it once', async () => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    let second!: Promise<boolean>;
    await act(async () => { second = now().send('And now?'); });
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    await act(async () => { talk.begin('And now?'); talk.finish(); await second; });
    expect(talk.did.opened).toHaveLength(1);
    expect(talk.did.sent[0]).toMatchObject({ terminal: 'terminal-1', text: 'And now?' });
    expect(users(now().events)).toHaveLength(2);
  });

  it('gives the words back where they were not entered', async () => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    talk.next.send = { kind: 'refused', code: 'talk-send-half-typed' };
    let result: boolean | null = null;
    await act(async () => { result = await now().send('And now?'); });
    expect(result).toBe(false);
    expect(now().status).toBe('ready');
    expect(users(now().events)).toHaveLength(1);
  });

  it('takes up a message that waited as a turn of its own, under the rules asked for it', async () => {
    const turnReadOnly = vi.fn(({ text }: { text: string }) => text === 'Second');
    const { talk, now, sent } = await working({ turnReadOnly });
    await act(async () => { await now().talk.queue('Second'); });
    expect(now().activeTurnReadOnly).toBe(false);
    await act(async () => { talk.finish(); talk.begin('Second'); await sent; });
    await waitFor(() => expect(now().activeTurnReadOnly).toBe(true));
    expect(users(now().events)).toHaveLength(2);
    await act(async () => talk.finish());
    await waitFor(() => expect(now().status).toBe('ready'));
  });

  it('goes on at the next message in another terminal, whose earlier lines are drawn once', async () => {
    const { talk, now } = await ended();
    expect(now().status).toBe('ready');
    expect(now().events).toHaveLength(1);
    talk.next.begins = {
      hasUnheardPast: true, stands: 'answered', turns: [turnOf('turn-1', { ended: { kind: 'whole' } })],
      lines: [lineOf('person-1', { kind: 'person', text: 'Write it down', written: 'at-the-start' }), lineOf('w1', saidOf('Done'))],
    };
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Go on'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-2'));
    expect(talk.did.opened[1]).toMatchObject({ conversation: { kind: 'goes-on', opened: talk.did.opened[0]!.id }, message: 'Go on' });
    expect(now().status).toBe('thinking');
    await act(async () => { talk.begin('Go on', 'at-the-start'); talk.finish(); await sent; });
    expect(users(now().events)).toHaveLength(2);
    expect(notices(now().events)).toEqual(['talk-unheard-past']);
  });

  it.each([
    ['at once', (talk: StandinTalk) => { talk.next.open = { kind: 'refused', why: CANNOT_GO_ON }; }, () => {}],
    ['after its terminal opened', () => {}, (talk: StandinTalk) => talk.tell({ kind: 'not-begun', why: 'did-not-go-on' })],
  ])('gives the words back where it is found %s that it cannot go on, and begins no other by itself', async (_, before, after) => {
    const { talk, now } = await ended();
    before(talk);
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    await act(async () => { after(talk); await sent; });
    expect(await sent).toBe(false);
    expect(now().error).toBe(`talk-open:${CANNOT_GO_ON}`);
    expect(users(now().events)).toHaveLength(1);
    expect(now().isUp).toBe(false);
    await act(async () => now().switchSession(null));
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(3));
    expect(talk.did.opened[2]!.conversation).toEqual({ kind: 'new' });
  });

  it.each([
    ['failed', { kind: 'failed', by: 'rate-limit' }, 'error'],
    ['was stopped in the terminal', { kind: 'stopped' }, 'ready'],
  ] as const)('rests where the turn %s', async (_, how, status) => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(how); await sent; });
    expect(now().status).toBe(status);
    expect(now().error !== null).toBe(status === 'error');
  });

  it('shows the terminal where nothing more is heard of it, and says of the turn that it is not known', async () => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.tell({ kind: 'heard', hears: 'no-more', lastHeardAt: null }); await sent; });
    expect(now().status).toBe('ready');
    expect(now().talk.needs).toBe('no-more');
  });

  it('stops by one Escape, and ends a terminal that does not heed it', async () => {
    const { talk, now } = await working();
    vi.useFakeTimers();
    await act(async () => now().stopTurn());
    expect(now().turnStopping).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(10));
    expect(talk.did.stopped).toEqual(['terminal-1']);
    await act(async () => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS));
    expect(talk.did.ended).toEqual(['terminal-1']);
    expect(now().status).toBe('ready');
  });

  it('asks for its terminal where nothing is heard, and goes back once it reports', async () => {
    const { talk, now } = await panel();
    vi.useFakeTimers();
    await act(async () => { void now().send('Hello'); await vi.advanceTimersByTimeAsync(10); });
    expect(now().talk).toMatchObject({ terminal: 'terminal-1', needs: null });
    await act(async () => vi.advanceTimersByTimeAsync(LONG_UNHEARD_MS));
    expect(now().talk.needs).toBe('first');
    await act(async () => talk.begin('Hello', 'at-the-start'));
    expect(now().talk.needs).toBeNull();
  });
});

describe('a write', () => {
  it('waits for the person, and goes on by their allow once its undo stands', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending?.request.filePath).toBe('/work/lamps/notes/a.md'));
    expect(rule.asked[0]).toMatchObject({ vaultPath: ROOT, request: { kind: 'in-talk', terminal: 'terminal-1', ask: 'a1' } });
    expect(talk.did.answers).toHaveLength(0);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'person' }]));
    expect(undo.order).toEqual(['copy', 'set-aside']);
  });

  it('applies by the setting only where the rule and the undo allow it', async () => {
    rule.verdict = APPLIES;
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'setting' }]));
    undo.ready = false;
    await asks(talk, 'a2', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(talk.answersTo('a2')).toEqual([]);
    expect(notices(now().events)).toContain('undo-not-ready');
  });

  it('waits under Ask before every write though the rule would apply it', async () => {
    writeAskBeforeEveryWrite(true);
    rule.verdict = APPLIES;
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(talk.did.answers).toHaveLength(0);
  });

  it('is refused where the screen refuses it, whatever the setting', async () => {
    rule.verdict = APPLIES;
    const { talk } = await working({ autoDecide: () => ({ reject: 'notes/a.md' }) });
    await asks(talk, 'a1', write());
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'refuse', by: 'screen-rule' }]));
  });

  it.each<[string, Partial<UseAcpSessionOptions>]>([
    ['the screen keeps the card', { autoDecide: () => ({ ask: true }) }],
    ['the screen could not judge', { autoDecide: () => { throw new Error('gone'); } }],
    ['the turn only answers', { turnReadOnly: () => true }],
  ])('waits for the person where %s, whatever the setting', async (_, options) => {
    rule.verdict = APPLIES;
    const { talk, now } = await working(options);
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(talk.did.answers).toHaveLength(0);
  });

  it('never passes by a rule or the setting where its arguments were cut, and still by the person', async () => {
    rule.verdict = APPLIES;
    const { talk, now } = await working({ autoDecide: () => 'notes/a.md' });
    await asks(talk, 'a1', write(), { arguments: { json: '{"file_path":"notes/a.md"', isCut: true } });
    await waitFor(() => expect(now().pending?.request.onlyPerson).toBe('cut'));
    expect(rule.asked).toHaveLength(0);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'person' }]));
  });

  it('is refused by a screen though its arguments were cut', async () => {
    const { talk } = await working({ autoDecide: () => ({ reject: 'notes/a.md' }) });
    await asks(talk, 'a1', write(), { arguments: { json: '{', isCut: true } });
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'refuse', by: 'screen-rule' }]));
  });

  it('is refused before its terminal ends when the panel goes', async () => {
    const { talk, now, hook } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    hook.unmount();
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
    expect(talk.answersTo('a1').map(({ kind }) => kind)).toEqual(['refuse']);
    expect(talk.did.order.slice(-2)).toEqual(['answer:refuse', 'end']);
  });

  it('is refused when the person changes the conversation', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    await act(async () => now().switchSession(null));
    expect(talk.answersTo('a1').map(({ kind }) => kind)).toEqual(['refuse']);
    expect(now().events).toEqual([]);
  });

  it('is refused when the panel goes while the rule is asked, though the rule would apply it', async () => {
    let judged!: (verdict: HostedVerdict) => void;
    rule.verdict = new Promise<HostedVerdict>((resolve) => { judged = resolve; });
    const { talk, hook } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(rule.asked).toHaveLength(1));
    hook.unmount();
    judged(APPLIES);
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
    expect(talk.answersTo('a1').map(({ kind }) => kind)).toEqual(['refuse']);
  });

  it('is refused by Stop, before the Escape', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    await act(async () => now().stopTurn());
    await waitFor(() => expect(talk.did.stopped).toHaveLength(1));
    expect(talk.did.order.slice(-2)).toEqual(['answer:refuse', 'stop']);
    expect(now().pending).toBeNull();
  });

  it('answered in the terminal first gets no answer from here, and the panel says that an undo may miss it', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    const left = now().pending!;
    await act(async () => talk.tell({ kind: 'ask-over', id: 'a1' }, { kind: 'stands', stands: 'works' }));
    expect(now().pending).toBeNull();
    await act(async () => left.resolve(ALLOW_ONCE));
    expect(talk.did.answers).toHaveLength(0);
    expect(notices(now().events)).toContain('question-left');
  });

  it('gets its own answer where two stand, one after the other', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write('notes/a.md'));
    await asks(talk, 'a2', write('notes/b.md'));
    await waitFor(() => expect(now().pending?.request.requestId).toBe('a1'));
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(now().pending?.request.requestId).toBe('a2'));
    expect(talk.answersTo('a2')).toEqual([]);
    await act(async () => now().pending!.resolve(null));
    await waitFor(() => expect(talk.answersTo('a2')).toEqual([{ kind: 'refuse', by: 'person' }]));
    expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'person' }]);
  });

  it('asks the person again, and only them, where an answer was lost', async () => {
    rule.verdict = APPLIES;
    const { talk, now } = await working();
    talk.next.answer = 'failed';
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending?.lostAnswers).toBe(1));
    talk.next.answer = 'done';
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'setting' }, { kind: 'allow-once', by: 'person' }]));
  });

  it('of a turn typed in the terminal waits for the copy that its undo needs', async () => {
    const { talk, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    rule.verdict = APPLIES;
    let copied!: () => void;
    undo.copy = new Promise((resolve) => { copied = resolve; });
    await act(async () => talk.begin('From the terminal', 'elsewhere'));
    await asks(talk, 'a1', write());
    await waitFor(() => expect(undo.begins).toBe(2));
    expect(talk.did.answers).toHaveLength(0);
    await act(async () => copied());
    await waitFor(() => expect(talk.answersTo('a1')).toEqual([{ kind: 'allow-once', by: 'setting' }]));
  });
});

it('answers a choice by its picks alone', async () => {
  const { talk, now } = await working({ autoDecide: () => 'anything' });
  await asks(talk, 'a1', { kind: 'choice', questions: [{ text: 'Which?', takesSeveral: false, options: [{ label: 'A', description: '' }] }] });
  await waitFor(() => expect(now().pending?.choose).toBeDefined());
  await act(async () => now().pending!.choose!([[]]));
  expect(talk.did.answers).toHaveLength(0);
  await act(async () => now().pending!.choose!([['A']]));
  await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'a1', answer: { kind: 'choose', picked: [['A']] }, by: 'person' }]));
});

it('says a mode that lets writes pass, and stops the turn under Ask before every write', async () => {
  const movedTo = (mode: string): Partial<TalkView> => ({ stands: 'works', runsWith: { mode, model: null } });
  const { talk, now } = await working();
  await act(async () => talk.snapshot(movedTo('acceptEdits')));
  expect(notices(now().events)).toContain('mode-moved');
  cleanup();
  writeAskBeforeEveryWrite(true);
  const strict = await working();
  await act(async () => strict.talk.snapshot(movedTo('bypassPermissions')));
  expect(notices(strict.now().events)).toContain('mode-stopped');
  await waitFor(() => expect(strict.talk.did.stopped).toHaveLength(1));
});

it('takes another mode by going on in a new terminal', async () => {
  const { talk, now, sent } = await working();
  await act(async () => { talk.finish(); await sent; });
  await act(async () => now().chooseMode('plan'));
  expect(talk.did.ended).toEqual(['terminal-1']);
  await act(async () => { void now().send('Plan it'); });
  await waitFor(() => expect(talk.did.opened).toHaveLength(2));
  expect(talk.did.opened[1]).toMatchObject({ mode: 'plans', conversation: { kind: 'goes-on' } });
});

it('tells who waits that a step ended, and how', async () => {
  const onToolSettled = vi.fn();
  const { talk, now } = await working({ onToolSettled });
  await act(async () => talk.add('c1', stepOf({ command: 'ls' }, 'runs')));
  expect(now().events.at(-1)).toMatchObject({ kind: 'tool', status: 'in_progress' });
  await act(async () => talk.tell({ kind: 'step-became', id: 'c1', state: 'done', startedAt: null, endedAt: null, returned: 'nothing' }));
  expect(now().events.at(-1)).toMatchObject({ status: 'completed' });
  expect(onToolSettled).toHaveBeenCalledWith('c1', 'completed');
});
