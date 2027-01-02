import { act, cleanup, renderHook } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Ended, TalkView, Wanted, WhyHeldBack } from '@/shared/contract/task-asks';
import { askOf, did as stepOf, lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { pickAhead } from '../session-choices/picked-ahead';
import { agentsEnded } from '@/tests/helpers/agents-ended';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';
import { waitFor } from '@/tests/helpers/wait-for';

const undo = vi.hoisted(() => ({ copies: 0, told: [] as string[] }));
vi.mock('@/shared/lib/agent-undo', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/shared/lib/agent-undo')>();
  return {
    ...real,
    isAgentUndoAvailable: () => true,
    beginUndoTurn: async () => {
      undo.copies += 1;
      return { ready: false, reason: 'store-unavailable' };
    },
    noteAppKeptUndoTurn: (root: string, conversation: string) => {
      const kept = real.noteAppKeptUndoTurn(root, conversation);
      undo.told.push(`follows ${conversation}`);
      return {
        opened: (isTaken: boolean) => { undo.told.push(isTaken ? 'taken' : 'none'); kept.opened(isTaken); },
        ended: () => { undo.told.push('ended'); kept.ended(); },
      };
    },
  };
});
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import type { UseTalkSessionOptions } from '../held-session';
import { forgetRememberedChoices, rememberedModel, rememberModel } from '../session-choices/remembered-choices';
import { AGENT_EXITED } from '../trouble/talk-trouble';
import { ALLOW_ONCE } from './ask-of-talk';
import { openTalks } from './past-talks';
import { CANNOT_GO_ON, RUNS_ELSEWHERE, type TalkOpened } from './talk-contract';
import { LONG_UNHEARD_MS, TURN_STOP_GRACE_MS, useTalkSession } from './use-talk-session';

const ROOT = '/work/lamps';
const write = (file = 'notes/a.md'): Wanted => ({ kind: 'write', file, text: 'one', others: [] });
type Rows = ReturnType<typeof useTalkSession>['events'];

async function panel(options: Partial<UseTalkSessionOptions> = {}, talk = standinTalk()) {
  const props = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, ...options } as UseTalkSessionOptions;
  const hook = renderHook(() => useTalkSession(props, talk.wire));
  await act(async () => hook.result.current.start());
  return { talk, hook, now: () => hook.result.current };
}

/** The first message: it opens the terminal, and its turn begins. */
async function working(options: Partial<UseTalkSessionOptions> = {}, text = 'Write it down') {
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
  forgetRememberedChoices();
  Object.assign(undo, { copies: 0, told: [] });
  writeAskBeforeEveryWrite(false);
});
afterEach(async () => {
  cleanup();
  await agentsEnded();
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
    expect(talk.did.opened[0]).toMatchObject({ folder: ROOT, conversation: { kind: 'new' }, message: 'Hello', mode: 'the-persons', limit: 'follows', limitOfTalk: 'follows', run: { kind: 'in-the-folder' } });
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

  it('sends a request though the screen is drawn again while what it starts from is read', async () => {
    const talk = standinTalk();
    let isRead!: () => void;
    const captureTaskBaseline = () => new Promise<null>((resolve) => { isRead = () => resolve(null); });
    const { result, rerender } = renderHook((turnReadOnly: () => boolean) =>
      useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, captureTaskBaseline, turnReadOnly } as unknown as UseTalkSessionOptions, talk.wire), { initialProps: () => false });
    await act(async () => result.current.start());
    await act(async () => { void result.current.send('Map the code'); });
    rerender(() => false);
    await act(async () => isRead());
    await waitFor(() => expect(talk.did.opened.map(({ message }) => message)).toEqual(['Map the code']));
  });

  it('is ready where the panel was taken away and put back before the end of the last one was over', async () => {
    const talk = standinTalk();
    const { result } = renderHook(() => {
      const session = useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT } as UseTalkSessionOptions, talk.wire);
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

  it.each(['command-entered', 'typed-only'] as const)('rests after a command that was %s, and draws the turn that comes of it under the row that stands', async (kind) => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    talk.next.send = { kind };
    let next!: Promise<boolean>;
    await act(async () => { next = now().send('/init'); });
    const { id } = talk.did.sent[0]!;
    if (kind === 'command-entered') await act(async () => talk.tell({ kind: 'sending', message: { id, text: '/init', state: { kind } } }));
    await act(async () => { expect(await next).toBe(true); });
    expect(now()).toMatchObject({ status: 'ready', error: null });
    expect(now().talk).toMatchObject(kind === 'command-entered' ? { command: id, needs: null } : { command: null, needs: 'typed' });
    expect(users(now().events)).toHaveLength(2);
    await act(async () => { if (kind === 'command-entered') talk.tell({ kind: 'sending-became', state: { kind: 'sent' } }); talk.begin('/init'); });
    expect(now().status).toBe('thinking');
    expect(now().talk).toMatchObject({ command: null, needs: null });
    expect(users(now().events)).toHaveLength(2);
    await act(async () => talk.finish());
    await waitFor(() => expect(now().status).toBe('ready'));
  });

  it('rests as well after a command that opened its terminal', async () => {
    const { talk, now } = await ended();
    let next!: Promise<boolean>;
    await act(async () => { next = now().send('/usage'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-2'));
    await act(async () => talk.tell({ kind: 'heard', hears: 'yes', lastHeardAt: null }, { kind: 'sending', message: { id: 'of-the-terminal', text: '/usage', state: { kind: 'command-entered' } } }));
    await act(async () => { expect(await next).toBe(true); });
    expect(now()).toMatchObject({ status: 'ready', error: null });
    expect(now().talk.command).toBe('of-the-terminal');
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
      lines: [lineOf('person-1', { kind: 'person', text: 'Write it down', added: null, written: 'at-the-start' }), lineOf('w1', saidOf('Done'))],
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

  it('leaves the row of a request whose words nobody keeps above the reason why no terminal opened', async () => {
    const { talk, now } = await ended();
    talk.next.open = { kind: 'refused', why: 'talk-open-did-not-start' };
    await act(async () => { await now().send('A door sent this'); });
    expect(users(now().events)).toHaveLength(2);
    expect(now().status).toBe('error');
  });

  it('is at rest at once where Stop comes while its terminal opens, gives the words back, and ends that terminal before another', async () => {
    const { talk, now } = await ended();
    let opens!: (opened: TalkOpened) => void;
    talk.next.open = new Promise((resolve) => { opens = resolve; });
    const giveBack = vi.fn();
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Go on', undefined, undefined, () => true, giveBack); });
    await act(async () => { now().cancel(); await sent; });
    expect(await sent).toBe(false);
    expect(giveBack).toHaveBeenCalledWith('box');
    expect(now().status).toBe('ready');
    expect(users(now().events)).toHaveLength(1);
    const before = talk.did.ended.length;
    await act(async () => { void now().send('Another'); });
    expect(talk.did.opened).toHaveLength(2);
    await act(async () => { opens({ kind: 'opened', terminal: 'late', fixCommands: null, hand: { kind: 'none' }, standsIn: null }); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(3));
    expect(talk.did.ended.slice(before)).toEqual(['late']);
    expect(talk.did.order.slice(-2)).toEqual(['end', 'open']);
  });

  it.each([
    ['at once', (talk: StandinTalk) => { talk.next.open = { kind: 'refused', why: CANNOT_GO_ON }; }, () => {}],
    ['after its terminal opened', () => {}, (talk: StandinTalk) => talk.tell({ kind: 'not-begun', why: 'did-not-go-on' })],
  ])('gives the words back where it is found %s that it cannot go on, and begins no other by itself', async (_, before, after) => {
    const { talk, now } = await ended();
    before(talk);
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Go on', undefined, undefined, () => true); });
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
    expect(now().talk.needs).toBe('unheard');
    await act(async () => talk.begin('Hello', 'at-the-start'));
    expect(now().talk.needs).toBeNull();
  });
});

it('says that a program ended in the middle of an answer, though the turn is told over first', async () => {
  const { talk, now, sent } = await working();
  // As Rust tells it: the turn, then where the agent stands.
  await act(async () => {
    talk.tell({ kind: 'turned', turn: turnOf('turn-1', { ended: { kind: 'not-told' } }) }, { kind: 'stands', stands: 'ended' });
    await sent;
  });
  expect(now().status).toBe('error');
  expect(now().error).toBe(AGENT_EXITED);
  expect(now().isUp).toBe(false);
  expect(notices(now().events)).toEqual([]);
  await act(async () => now().retry());
  expect(now().status).toBe('ready');
  expect(notices(now().events)).toEqual(['turn-failed-before-answer']);
});

describe('a turn that follows is begun as its own', () => {
  const ONLY_LOOK = 'Only look at it';
  const readsOnly = ({ text }: { text: string }) => text === ONLY_LOOK;
  const settled = () => act(async () => { await Promise.resolve(); });

  it('though its message was heard while the one before ran', async () => {
    const onTurnStarted = vi.fn(() => null);
    const { talk, now, sent } = await working({ turnReadOnly: readsOnly, onTurnStarted });
    await act(async () => { await now().talk.queue(ONLY_LOOK); talk.waits(ONLY_LOOK); });
    expect(now().talk.waiting.map(({ text }) => text)).toEqual([ONLY_LOOK]);
    expect(users(now().events)).toHaveLength(1);
    await act(async () => { talk.finish(); talk.goOn(); talk.ask('a1', write()); await sent; });
    await waitFor(() => expect(now().pending?.request.requestId).toBe('a1'));
    expect(now().activeTurnReadOnly).toBe(true);
    expect(now().pending?.origin?.turn?.text).toBe(ONLY_LOOK);
    expect(onTurnStarted).toHaveBeenLastCalledWith(expect.objectContaining({ text: ONLY_LOOK }));
    expect(now().talk.waiting).toEqual([]);
    expect(users(now().events)).toHaveLength(2);
    expect(talk.did.answers).toEqual([]);
  });

  it('where two that waited follow each other at once', async () => {
    const { talk, now, sent } = await working({ turnReadOnly: readsOnly });
    await act(async () => { await now().talk.queue('Second'); talk.waits('Second'); talk.finish(); await sent; talk.goOn(); });
    await act(async () => { await now().talk.queue(ONLY_LOOK); talk.waits(ONLY_LOOK); });
    talk.next.step.set('c1', { given: { kind: 'tool', name: 'mcp__atlas__get_concepts', fields: [] }, returned: null } as never);
    await act(async () => {
      talk.add('c1', stepOf({ tool: 'mcp__atlas__get_concepts', isAtlas: true, does: 'read' }, 'done'));
      talk.finish(); talk.goOn(); talk.ask('a1', write());
    });
    await waitFor(() => expect(now().pending?.request.requestId).toBe('a1'));
    expect(now()).toMatchObject({ status: 'thinking', activeTurnReadOnly: true });
    expect(talk.did.answers).toEqual([]);
  });

  it('and where a helper asks, and nothing says of which turn it is, the card names no request', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write(), { helper: { id: 'h1', kind: null } as never, step: null });
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(now().pending!.origin).toBeUndefined();
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once']));
  });

  it('and does not take the end of another turn for its own', async () => {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    let second!: Promise<boolean>;
    let isOver = false;
    await act(async () => { second = now().send('And now?'); void second.then(() => { isOver = true; }); });
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    await act(async () => { talk.goOn(); talk.waits('And now?'); talk.finish(); });
    await settled();
    expect(isOver).toBe(false);
    await act(async () => { talk.goOn(); talk.finish(); await second; });
    expect(now().status).toBe('ready');
    expect(users(now().events)).toHaveLength(2);
  });
});

describe('an opening', () => {
  it.each<[string, (shown: Awaited<ReturnType<typeof panel>>) => void]>([
    ['another conversation is begun', ({ now }) => void now().switchSession(null)],
    ['the panel goes', ({ hook }) => hook.unmount()],
  ])('that is still on its way when %s is ended as soon as it is there', async (_, leave) => {
    const shown = await panel();
    const { talk, now } = shown;
    let opened!: () => void;
    talk.next.open = new Promise((resolve) => { opened = () => resolve({ kind: 'opened', terminal: 'terminal-1', fixCommands: null, hand: { kind: 'none' }, standsIn: null }); });
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    await act(async () => { leave(shown); });
    await act(async () => { opened(); });
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
  });

  it('whose answer is lost is asked for again by the same id, and its terminal is followed', async () => {
    const { talk, now } = await panel();
    talk.next.open = { kind: 'unknown' };
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(now().talk.terminal).not.toBeNull());
    expect(new Set(talk.did.opened.map(({ id }) => id)).size).toBe(1);
    expect(talk.did.opened).toHaveLength(2);
  });

  it('of which nothing is ever heard leaves no terminal behind', async () => {
    const { talk, now } = await panel();
    talk.next.isLostAtOnce = true;
    let result: boolean | null = null;
    await act(async () => { result = await now().send('Write it down'); });
    expect(result).toBe(true);
    expect(now()).toMatchObject({ status: 'error', isUp: false });
  });
});

it('answers a question once, also where the whole conversation comes again meanwhile', async () => {
  const { talk, now } = await working();
  let done!: () => void;
  talk.next.answer = new Promise((resolve) => { done = () => resolve('done'); });
  await asks(talk, 'a1', write());
  await waitFor(() => expect(now().pending).not.toBeNull());
  await act(async () => now().pending!.resolve(ALLOW_ONCE));
  await waitFor(() => expect(talk.did.answers).toHaveLength(1));
  await act(async () => talk.snapshot({ stands: 'asks', turns: [turnOf('turn-1')], lines: [lineOf('person-1', { kind: 'person', text: 'Write it down', added: null, written: 'at-the-start' }, 'turn-1')], asks: [askOf('a1', write())] }));
  expect(now().pending).toBeNull();
  await act(async () => done());
  expect(talk.did.answers).toHaveLength(1);
});

describe('a write', () => {
  it('waits for the person, and goes on by their allow', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending?.request.filePath).toBe('/work/lamps/notes/a.md'));
    expect(talk.did.answers).toHaveLength(0);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once']));
    expect(undo.copies, 'Atlas takes the copy, and the page none').toBe(0);
  });

  it.each<[string, Partial<UseTalkSessionOptions>, Wanted?]>([
    ['the setting applies such writes', {}],
    ['the turn only answers', { turnReadOnly: () => true }],
    ['it only reads', {}, { kind: 'tool', name: 'Read', fields: [] }],
  ])('is let through by nobody but the person, also where %s', async (_, options, what = write()) => {
    const { talk, now } = await working(options);
    await asks(talk, 'a1', what);
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(talk.did.answers).toEqual([]);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once']));
  });

  it('is refused before its terminal ends when the panel goes', async () => {
    const { talk, now, hook } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    hook.unmount();
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
    expect(talk.answersTo('a1')).toEqual(['refuse']);
    expect(talk.did.order.slice(-2)).toEqual(['answer:refuse', 'end']);
  });

  it('is refused when the person changes the conversation', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    await act(async () => now().switchSession(null));
    expect(talk.answersTo('a1')).toEqual(['refuse']);
    expect(now().events).toEqual([]);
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
    await waitFor(() => expect(talk.answersTo('a2')).toEqual(['refuse']));
    expect(talk.answersTo('a1')).toEqual(['allow-once']);
  });

  it('is asked again where its answer was lost', async () => {
    const { talk, now } = await working();
    talk.next.answer = 'failed';
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(now().pending?.lostAnswers).toBe(1));
    talk.next.answer = 'done';
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once', 'allow-once']));
  });

  it('is refused where Stop comes after the press and before the answer left', async () => {
    const { talk, now } = await working({ approvalSettleMs: 5_000 });
    await asks(talk, 'a1', { kind: 'tool', name: 'mcp__atlas__add_concept', fields: [] }, { isAtlas: true, tool: 'mcp__atlas__add_concept' });
    await waitFor(() => expect(now().pending?.request.reviewKind).toBe('ontology-write'));
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    expect(talk.did.answers).toEqual([]);
    await act(async () => now().stopTurn());
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['refuse']));
  });

  it('is refused where Stop comes in the moment of the press', async () => {
    const { talk, now } = await working();
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    await act(async () => { now().pending!.resolve(ALLOW_ONCE); now().stopTurn(); });
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['refuse']));
  });

  it.each([[true], [undefined]])('says %s of the place of its screen, which decides nothing', async (isOutside) => {
    const { talk, now } = await working({ isOutsidePlace: () => isOutside === true });
    await asks(talk, 'a1', write());
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(now().pending!.isOutsidePlace).toBe(isOutside);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once']));
  });

  it('is allowed as Claude Code offers it by the place of that offer, on the press alone', async () => {
    const { talk, now } = await working();
    const hidden = { kind: 'mode', mode: 'bypassPermissions', lasts: 'this-session' } as const;
    const shown = { kind: 'mode', mode: 'acceptEdits', lasts: 'this-session' } as const;
    await asks(talk, 'a1', write(), { offers: [hidden, shown] });
    await waitFor(() => expect(now().pending?.offer).toMatchObject(shown));
    expect(talk.did.answers).toEqual([]);
    await act(async () => now().pending!.offer!.take());
    await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'a1', answer: { kind: 'allow-as-offered', offer: 1 } }]));
  });
});

describe('whose word the hand of the agent goes by', () => {
  it('is that of who wrote each message, at the opening, in a turn and while one runs', async () => {
    const { talk, now, sent } = await working({ mayHaveHand: true });
    expect(talk.did.opened[0]).toMatchObject({ mayHaveHand: true, handFor: 'person' });
    await act(async () => { await now().talk.queue('And the calendar.'); });
    await act(async () => { talk.finish(); await sent; });
    await act(async () => { void now().send('Go on.', undefined, 'app'); });
    await waitFor(() => expect(talk.did.sent.map(({ handFor }) => handFor)).toEqual(['person', 'app']));
  });

  it.each<[string, Partial<UseTalkSessionOptions>]>([
    ['a request that is withheld from it', { mayHaveHand: true, isHandWithheld: () => true }],
    ['a panel that was put away before the request went', { mayHaveHand: true, putAway: true }],
  ])('is nobody\'s for %s', async (_, options) => {
    const { talk, now } = await working(options);
    expect(talk.did.opened[0]).toMatchObject({ handFor: null });
    await act(async () => { await now().talk.queue('And the calendar.'); });
    expect(talk.did.sent).toMatchObject([{ handFor: null }]);
  });

  it('is asked of no panel that never said it shows what the hand does', async () => {
    const { talk } = await working();
    expect(talk.did.opened[0]).toMatchObject({ mayHaveHand: false });
  });
});

describe('what a message lets the agent do', () => {
  type Limits = { limit: string; limitOfTalk: string };
  it.each<[string, Partial<UseTalkSessionOptions>, Limits]>([
    ['goes by the person’s own settings', {}, { limit: 'follows', limitOfTalk: 'follows' }],
    ['asks before each write where the screen is set so', { asksEachWrite: true }, { limit: 'follows', limitOfTalk: 'asks-each-write' }],
    ['asks before each write of a turn that only answers', { turnAsksEachWrite: () => true }, { limit: 'asks-each-write', limitOfTalk: 'follows' }],
    ['only reads where the turn does', { turnReadOnly: () => true, turnAsksEachWrite: () => true }, { limit: 'reads-only', limitOfTalk: 'follows' }],
  ])('%s, at the opening and at each message', async (_, options, limits) => {
    const { talk, now, sent } = await working(options);
    expect(talk.did.opened[0]).toMatchObject(limits);
    await act(async () => { talk.finish(); await sent; });
    await act(async () => { void now().send('And now?'); });
    await waitFor(() => expect(talk.did.sent).toMatchObject([{ limit: limits.limit }]));
    expect(talk.did.held).toEqual([]);
  });

  it('is held from the press of the setting on, in the middle of a turn, and let go with it', async () => {
    const { talk } = await working();
    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(talk.did.held).toEqual([{ terminal: 'terminal-1', limitOfTalk: 'asks-each-write', keepsAsking: false }]));
    await act(async () => writeAskBeforeEveryWrite(false));
    await waitFor(() => expect(talk.did.held.at(-1)).toEqual({ terminal: 'terminal-1', limitOfTalk: 'follows', keepsAsking: false }));
    expect(talk.did.ended).toEqual([]);
  });

  it('ends the terminal where nobody says that the stricter limit holds, and the next one begins with it', async () => {
    const { talk, now, sent } = await working();
    talk.next.isHeld = 'not-held';
    await act(async () => writeAskBeforeEveryWrite(true));
    await act(async () => { await sent; });
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
    expect(notices(now().events)).toContain('allow-taken-back');
    await waitFor(() => expect(now().status).toBe('ready'));
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened[1]).toMatchObject({ limitOfTalk: 'asks-each-write', conversation: { kind: 'goes-on' } });
  });

  it('keeps the stricter one where nobody says that it was let go', async () => {
    const { talk } = await working({ asksEachWrite: false });
    await act(async () => writeAskBeforeEveryWrite(true));
    await waitFor(() => expect(talk.did.held).toHaveLength(1));
    talk.next.isHeld = 'not-held';
    await act(async () => writeAskBeforeEveryWrite(false));
    await waitFor(() => expect(talk.did.held).toHaveLength(2));
    expect(talk.did.ended).toEqual([]);
  });

  it('is let go in the terminal that began under it, with no new one', async () => {
    writeAskBeforeEveryWrite(true);
    const { talk, now, sent } = await working();
    await act(async () => writeAskBeforeEveryWrite(false));
    await waitFor(() => expect(talk.did.held).toEqual([{ terminal: 'terminal-1', limitOfTalk: 'follows', keepsAsking: false }]));
    await act(async () => { talk.finish(); await sent; });
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    expect(talk.did.ended).toEqual([]);
    expect(talk.did.opened).toHaveLength(1);
  });

  it('asks before each write from an investigation on, for the whole conversation', async () => {
    const { talk, now } = await panel();
    const guard = { runtimeId: 'claude-acp', revalidate: async () => true };
    await act(async () => { void now().sendInvestigation('Why?', guard); });
    await waitFor(() => expect(talk.did.opened).toMatchObject([{ limitOfTalk: 'asks-each-write', keepsAsking: true }]));
    await act(async () => { talk.begin('Why?', 'at-the-start'); talk.finish(); });
    await waitFor(() => expect(now().status).toBe('ready'));
    await act(async () => { void now().send('And now?'); });
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    expect(talk.did.held).toEqual([]);
  });

  it('sends no investigation whose map changed since it was asked', async () => {
    const { talk, now } = await panel();
    const guard = { runtimeId: 'claude-acp', revalidate: async () => false };
    await act(async () => { expect(await now().sendInvestigation('Why?', guard)).toBe(false); });
    expect(talk.did.opened).toEqual([]);
    expect(now().status).toBe('ready');
    await act(async () => { void now().send('Write it down'); });
    await waitFor(() => expect(talk.did.opened).toMatchObject([{ limitOfTalk: 'follows', keepsAsking: false }]));
  });

  it('opens the talk of a job with the job’s own instructions, on its own list', async () => {
    const { talk, now } = await panel({ job: 'jobs/refunds.md', systemPromptAppendix: 'Ask, do not guess.' });
    await act(async () => { void now().send('May we refund?'); });
    await waitFor(() => expect(talk.did.opened).toMatchObject([{ panel: { kind: 'of-a-job', job: 'jobs/refunds.md' }, instructions: expect.stringContaining('Ask, do not guess.') }]));
  });

  it('shows the first message once while it waits to be held to it', async () => {
    const { talk, now } = await panel({ turnReadOnly: () => true });
    await act(async () => { void now().send('Only look'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-1'));
    const message = talk.did.opened[0]!.message!;
    await act(async () => talk.tell({ kind: 'sending', message: { id: 'm1', text: message, state: { kind: 'typing' } } }));
    expect(now().talk.turnMessage).toBe('m1');
    expect(users(now().events)).toHaveLength(1);
    await act(async () => talk.tell({ kind: 'sending', message: { id: 'm1', text: message, state: { kind: 'not-entered', why: 'nothing-holds' } } }));
    expect(now().talk.turnMessage).toBeNull();
  });

  it('is given back with its words where nothing would hold the first message to it', async () => {
    const { talk, now } = await panel({ turnReadOnly: () => true });
    let sent!: Promise<boolean>;
    await act(async () => { sent = now().send('Only look'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-1'));
    const message = talk.did.opened[0]!.message!;
    await act(async () => talk.tell({ kind: 'heard', hears: 'nothing', lastHeardAt: null }, { kind: 'sending', message: { id: 'm1', text: message, state: { kind: 'not-entered', why: 'nothing-holds' } } }));
    expect(await act(async () => sent)).toBe(false);
    expect(now().status).toBe('ready');
    expect(now().talk.view?.sending?.state).toEqual({ kind: 'not-entered', why: 'nothing-holds' });
    expect(users(now().events)).toEqual([]);
    expect(notices(now().events)).toEqual(['talk-nothing-told']);
    expect(talk.did.ended).toEqual([]);
  });
});

describe('the undo of a turn', () => {
  it('is followed by the name its conversation was opened with, from its message to its end', async () => {
    const { talk, now, sent } = await working();
    expect(talk.did.opened[0]!.id).toBe(now().sessionId);
    expect(undo.told).toEqual([`follows ${now().sessionId}`]);
    await act(async () => talk.undo({ kind: 'ready', turn: 'undo-1' }));
    await act(async () => { talk.finish(); await sent; });
    expect(undo.told.slice(1)).toEqual(['taken', 'ended']);
    expect(notices(now().events)).toEqual([]);
  });

  it('is said once where there is none', async () => {
    const { talk, now } = await working();
    await act(async () => { talk.undo({ kind: 'not-ready', why: 'too-slow' }); talk.undo({ kind: 'not-ready', why: 'too-slow' }); });
    expect(undo.told.slice(1)).toEqual(['none']);
    expect(now().events.filter(({ kind }) => kind === 'notice')).toMatchObject([{ text: 'talk-no-undo', detail: 'too-slow' }]);
  });

  it('of a turn typed in the terminal is followed too', async () => {
    const { talk, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    await act(async () => talk.begin('From the terminal', 'elsewhere'));
    expect(undo.told.filter((said) => said.startsWith('follows'))).toHaveLength(2);
  });

  it('goes by another name where the first opening became no conversation', async () => {
    const { talk, now } = await panel();
    talk.next.open = { kind: 'refused', why: 'talk-open-no-program' } as never;
    await act(async () => { await now().send('Hello'); });
    await act(async () => { void now().send('Hello'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened[1]!.id).not.toBe(talk.did.opened[0]!.id);
    expect(talk.did.opened[1]!.id).toBe(now().sessionId);
  });
});

describe('a step that Atlas judged', () => {
  const judged = async (heldBack: WhyHeldBack | null, codes: string[] = []) => {
    const shown = await working();
    await act(async () => shown.talk.add('c1', stepOf({ command: null, files: ['organization/people/a.md'], tool: 'Write', does: 'change' }, 'runs')));
    const notes = codes.map((code) => ({ place: '', code, detail: '' }));
    await act(async () => shown.talk.tell(
      { kind: 'step-became', id: 'c1', state: heldBack ? 'refused' : 'done', startedAt: null, endedAt: null, returned: 'nothing' },
      { kind: 'step-judged', id: 'c1', heldBack, notes },
    ));
    return shown.now().events.slice(1);
  };

  it.each<[WhyHeldBack, object]>([
    [{ kind: 'reads-only' }, { detail: 'organization/people/a.md', because: { heldBack: 'reads-only' } }],
    [{ kind: 'persons-words', file: 'organization/people/a.md', words: 'mine' }, { detail: 'organization/people/a.md', because: { problems: [{ code: 'mine-changed' }] } }],
  ])('says under its row why it did not run: %o', async (heldBack, notice) => {
    expect(await judged(heldBack)).toMatchObject([{ kind: 'tool', id: 'c1' }, { kind: 'notice', text: 'auto-refused', ...notice }]);
  });

  it('names a tool of Atlas by its own name, without that of its server', async () => {
    const { talk, now } = await working();
    await act(async () => talk.add('c1', stepOf({ command: null, files: [], description: null, tool: 'mcp__atlas-vault-x7__add_concepts', isAtlas: true, does: 'other' }, 'runs')));
    await act(async () => talk.tell(
      { kind: 'step-became', id: 'c1', state: 'refused', startedAt: null, endedAt: null, returned: 'nothing' },
      { kind: 'step-judged', id: 'c1', heldBack: { kind: 'reads-only' }, notes: [] },
    ));
    expect(now().events.at(-1)).toMatchObject({ kind: 'notice', text: 'auto-refused', detail: 'add_concepts' });
  });

  it('says what does not fit in what it wrote', async () => {
    expect(await judged(null, ['bad-date', 'quote-missing'])).toMatchObject([
      { kind: 'tool', id: 'c1' }, { kind: 'notice', text: 'written-not-fitting', because: { problems: [{ code: 'bad-date' }, { code: 'quote-missing' }] } },
    ]);
  });

  it.each(['answer-may-not-have-arrived', 'not-seen-by-the-guard'])('says that its own check missed a call, beside what does not fit: %s', async (code) => {
    expect(await judged(null, [code, 'no-such-code'])).toMatchObject([
      { kind: 'tool', id: 'c1' }, { kind: 'notice', text: code, detail: 'organization/people/a.md' }, { kind: 'notice', text: 'written-not-fitting', because: { problems: [{ code: 'no-such-code' }] } },
    ]);
  });

  it.each([['each-asks', 1], ['in-a-sandbox', 0]] as const)('says once that each command of a fix asks, where no sandbox holds them: %s', async (fixCommands, times) => {
    const talk = standinTalk();
    talk.next.open = { kind: 'opened', terminal: 'terminal-1', fixCommands, hand: { kind: 'none' }, standsIn: null };
    const { now } = await panel({ fixId: 'atlas/fix-1' }, talk);
    await act(async () => { void now().send('Fix it'); });
    await waitFor(() => expect(now().talk.terminal).toBe('terminal-1'));
    expect(talk.did.opened[0]!.run, 'which holds it to the worktree').toEqual({ kind: 'on-a-fix', fix: 'atlas/fix-1' });
    expect(notices(now().events).filter((text) => text === 'fix-commands-ask')).toHaveLength(times);
  });

  it('says whether the agent of the conversation on screen has the hand', async () => {
    const talk = standinTalk();
    const hand = { kind: 'name-taken', file: '/work/.mcp.json' } as const;
    talk.next.open = { kind: 'opened', terminal: 'terminal-1', fixCommands: null, hand, standsIn: null };
    const { now } = await panel({}, talk);
    expect(now().talk.hand).toBeNull();
    await act(async () => { void now().send('Press it'); });
    await waitFor(() => expect(now().talk.hand).toEqual(hand));
    await act(async () => { await now().switchSession(null); });
    expect(now().talk.hand, 'another conversation').toBeNull();
  });

  it('says under a failed step the first line of its reason', async () => {
    const { talk, now } = await working();
    await act(async () => talk.add('c1', stepOf({ command: 'curl example.test' }, 'runs')));
    talk.next.step.set('c1', { given: null, returned: { text: '\n  Auto mode denied this.\nMore of it', shows: { kind: 'all' } } } as never);
    await act(async () => talk.tell({ kind: 'step-became', id: 'c1', state: 'failed', startedAt: null, endedAt: null, returned: 'kept' } as never));
    await waitFor(() => expect(now().events.slice(1)).toMatchObject([
      { kind: 'tool', id: 'c1', status: 'failed' }, { kind: 'notice', text: 'step-failed', detail: 'Auto mode denied this.' },
    ]));
  });
});

it('answers a choice by its picks alone', async () => {
  const { talk, now } = await working();
  await asks(talk, 'a1', { kind: 'choice', questions: [{ text: 'Which?', takesSeveral: false, options: [{ label: 'A', description: '' }] }] });
  await waitFor(() => expect(now().pending?.choose).toBeDefined());
  await act(async () => now().pending!.choose!([[]]));
  expect(talk.did.answers).toHaveLength(0);
  await act(async () => now().pending!.choose!([['A']]));
  await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'a1', answer: { kind: 'choose', picked: [['A']] } }]));
});

it('says a mode that lets writes pass where somebody moved it, and not where each write asks all the same', async () => {
  const movedTo = (mode: string): Partial<TalkView> => ({ stands: 'works', runsWith: { mode, model: null } });
  const { talk, now } = await working();
  expect(now().choices).toMatchObject({ currentModeId: 'the-persons', modes: [{ id: 'the-persons' }, { id: 'plan' }] });
  await act(async () => talk.snapshot(movedTo('acceptEdits')));
  expect(now().choices.modes.map(({ id }) => id)).toEqual(['the-persons', 'plan', 'acceptEdits']);
  expect(now().choices.currentModeId).toBe('acceptEdits');
  expect(notices(now().events), 'the settings of the person named it').not.toContain('mode-moved');
  await act(async () => talk.snapshot(movedTo('plan')));
  await act(async () => talk.snapshot(movedTo('acceptEdits')));
  expect(notices(now().events)).toContain('mode-moved');
  cleanup();
  writeAskBeforeEveryWrite(true);
  const strict = await working();
  await act(async () => strict.talk.snapshot(movedTo('plan')));
  await act(async () => strict.talk.snapshot(movedTo('bypassPermissions')));
  expect(notices(strict.now().events)).toEqual([]);
  expect(strict.talk.did.stopped).toEqual([]);
});

describe('a terminal that is opened with nothing sent', () => {
  const atItsLine = (talk: StandinTalk, hears: TalkView['hears'] = 'yes') => act(async () => talk.tell({ kind: 'heard', hears, lastHeardAt: null }));
  const opened = (terminal: string): TalkOpened => ({ kind: 'opened', terminal, fixCommands: null, hand: { kind: 'none' }, standsIn: null });
  /** Its terminal comes once `comes` is called. */
  async function opening(more: Partial<UseTalkSessionOptions> = {}) {
    const shown = await panel(more);
    let comes!: (opened: TalkOpened) => void;
    shown.talk.next.open = new Promise((resolve) => { comes = resolve; });
    let press!: Promise<boolean>;
    await act(async () => { press = shown.now().talk.openTerminal(); });
    return { ...shown, press, comes: (what: TalkOpened) => act(async () => comes(what)) };
  }

  it('starts once with what the next message would have, and takes what is typed there as a turn', async () => {
    const { talk, now, press, comes } = await opening({ asksEachWrite: true });
    let again!: Promise<boolean>;
    await act(async () => { again = now().talk.openTerminal(); });
    await comes(opened('terminal-1'));
    expect(await Promise.all([press, again])).toEqual([true, true]);
    expect(talk.did.opened).toHaveLength(1);
    expect(talk.did.opened[0]).toMatchObject({ message: null, conversation: { kind: 'new' }, limitOfTalk: 'asks-each-write', handFor: null });
    expect(now()).toMatchObject({ status: 'ready', isUp: true, events: [] });
    await atItsLine(talk);
    await act(async () => talk.begin('Typed there', 'elsewhere'));
    expect(now().status).toBe('thinking');
    expect(users(now().events)).toHaveLength(1);
  });

  it('gets the message that was sent meanwhile, once, when it stands at its line', async () => {
    const { talk, now, comes } = await opening();
    await act(async () => { void now().send('Hello'); });
    expect(users(now().events)).toHaveLength(1);
    await comes(opened('terminal-1'));
    expect(talk.did.sent).toEqual([]);
    await atItsLine(talk);
    await waitFor(() => expect(talk.did.sent.map(({ terminal, text }) => [terminal, text])).toEqual([['terminal-1', 'Hello']]));
    await act(async () => talk.begin('Hello'));
    expect(talk.did.opened).toHaveLength(1);
    expect(users(now().events)).toHaveLength(1);
  });
});

it('takes another mode by going on in a new terminal', async () => {
  const { talk, now, sent } = await working();
  await act(async () => { talk.finish(); await sent; });
  await act(async () => now().chooseMode('plan'));
  expect(talk.did.ended).toEqual(['terminal-1']);
  await act(async () => { void now().send('Plan it'); });
  await waitFor(() => expect(talk.did.opened).toHaveLength(2));
  expect(talk.did.opened[1]).toMatchObject({ mode: 'plan', conversation: { kind: 'goes-on' } });
});

describe('choosing the model', () => {
  const modelOf = (talk: StandinTalk) => talk.did.opened.at(-1)!.model;
  const offers = (choices: ReturnType<typeof useTalkSession>['choices']) => choices.models.map(({ id }) => id);

  it('names none until one is chosen, and then goes on with it in a new terminal, typing nothing', async () => {
    const { talk, now, sent } = await working();
    expect(modelOf(talk)).toBeNull();
    await act(async () => { talk.finish(); await sent; });
    await act(async () => now().chooseModel('opus'));
    expect(now().choices.currentModelId).toBe('opus');
    expect([talk.did.ended, talk.did.sent]).toEqual([['terminal-1'], []]);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened[1]).toMatchObject({ model: 'opus', conversation: { kind: 'goes-on' } });
    expect(offers(now().choices), 'it keeps a chosen one as it goes on').not.toContain('the-persons');
  });

  it('is not taken while a turn runs, nor for a name nobody offers', async () => {
    const { talk, now, sent } = await working();
    await act(async () => now().chooseModel('opus'));
    expect([now().choices.currentModelId, talk.did.ended]).toEqual(['the-persons', []]);
    await act(async () => { talk.finish(); await sent; });
    await act(async () => now().chooseModel('something-else'));
    expect(now().choices.currentModelId).toBe('the-persons');
  });

  it('is kept for the next conversation of the folder, and not put on one of before', async () => {
    const talk = standinTalk();
    const first = await panel({}, talk);
    await act(async () => first.now().chooseModel('haiku'));
    await act(async () => first.now().switchSession(null));
    expect(first.now().choices.currentModelId).toBe('haiku');
    first.hook.unmount();
    talk.keep('c-6', {});
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(now()).toMatchObject({ status: 'ready', sessionId: 'c-6' }));
    expect(now().choices.currentModelId).toBe('the-persons');
  });

  it('thinks as long as was chosen from its next start on, which the next conversation of the folder keeps', async () => {
    const { talk, now, sent } = await working();
    await act(async () => now().chooseEffort('xhigh'));
    expect(now().choices.currentEffort, 'a turn runs').toBeNull();
    await act(async () => { talk.finish(); await sent; });
    await act(async () => now().chooseEffort('no such step'));
    expect(now().choices.currentEffort).toBeNull();
    await act(async () => now().chooseEffort('xhigh'));
    expect(talk.did.ended).toEqual(['terminal-1']);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened.map(({ effort }) => effort)).toEqual([null, 'xhigh']);
    await act(async () => { talk.finish(); });
    await act(async () => now().switchSession(null));
    expect(now().choices.currentEffort).toBe('xhigh');
  });

  it('keeps the model remembered for the folder where only the thinking length is chosen', async () => {
    rememberModel(ROOT, 'claude-acp', 'opus');
    const talk = standinTalk();
    talk.keep('c-6', {});
    const { now } = await panel({ resumeLatest: true }, talk);
    await act(async () => now().chooseEffort('high'));
    expect(rememberedModel(ROOT, 'claude-acp')).toBe('opus');
  });

  it('goes on with a chat of before by what was chosen before it stood', async () => {
    const talk = standinTalk();
    talk.keep('c-6', {});
    const { result } = renderHook(() => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, resumeLatest: true } as UseTalkSessionOptions, talk.wire));
    await act(async () => result.current.chooseModel('sonnet'));
    await act(async () => result.current.chooseEffort('high'));
    await act(async () => result.current.start());
    expect([result.current.sessionId, result.current.choices.currentModelId, result.current.choices.currentEffort]).toEqual(['c-6', 'sonnet', 'high']);
  });

  it('shows a chat while the folder is held without ending anything, and looks for agents nobody hears once it is free', async () => {
    const talk = standinTalk();
    talk.keep('c-6', {});
    const { result, rerender } = renderHook(({ folderHeld }) => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, resumeLatest: true, folderHeld } as UseTalkSessionOptions, talk.wire), { initialProps: { folderHeld: true } });
    await act(async () => { result.current.showKeptTalk?.(); });
    await waitFor(() => expect(talk.did.shown.length).toBe(1));
    expect([result.current.status, talk.did.opened, talk.did.ended]).toEqual(['idle', [], []]);
    talk.keep('c-7', { stands: 'works' }, { terminal: 'terminal-of-nobody' });
    rerender({ folderHeld: false });
    await act(async () => result.current.start());
    expect([result.current.status, talk.did.ended]).toEqual(['ready', ['terminal-of-nobody']]);
  });

  it('takes a model picked from the conversation of another agent, also in one of before', async () => {
    const talk = standinTalk();
    talk.keep('c-6', {});
    pickAhead(ROOT, 'claude-acp', { model: 'opus' });
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(now().choices.currentModelId).toBe('opus'));
    expect(now().sessionId).toBe('c-6');
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]).toMatchObject({ model: 'opus', conversation: { kind: 'goes-on' } });
  });

  describe('goes on with what was chosen in the conversation', () => {
    const shown = (now: () => ReturnType<typeof useTalkSession>) => [now().choices.currentModelId, now().choices.currentEffort];
    /** One that ran with Sonnet, thinking long, and rests. */
    const chosenIn = async () => {
      const talk = standinTalk();
      const one = await panel({}, talk);
      await act(async () => one.now().chooseModel('sonnet'));
      await act(async () => one.now().chooseEffort('high'));
      let sent!: Promise<boolean>;
      await act(async () => { sent = one.now().send('Write it down'); });
      await waitFor(() => expect(talk.did.opened).toHaveLength(1));
      await act(async () => talk.begin('Write it down', 'at-the-start'));
      await act(async () => { talk.finish(); await sent; });
      return { ...one, talk, id: talk.did.opened[0]!.id };
    };
    const leftAndBack = async ({ hook, talk }: { hook: { unmount: () => void }; talk: StandinTalk }) => {
      hook.unmount();
      await act(async () => {});
      const back = await panel({ resumeLatest: true }, talk);
      await waitFor(() => expect(back.now().status).toBe('ready'));
      return back;
    };

    it('as its panel is there again, whatever another conversation of the folder was given', async () => {
      const one = await chosenIn();
      rememberModel(ROOT, 'claude-acp', 'haiku');
      const { now } = await leftAndBack(one);
      expect([now().sessionId, ...shown(now)]).toEqual([one.id, 'sonnet', 'high']);
      expect(offers(now().choices), 'it keeps the one it ran with').not.toContain('the-persons');
      await act(async () => { void now().send('Go on'); });
      await waitFor(() => expect(one.talk.did.opened).toHaveLength(2));
      expect(one.talk.did.opened[1]).toMatchObject({ model: 'sonnet', effort: 'high', conversation: { kind: 'goes-on' } });
    });

    it('as it is opened from the past ones', async () => {
      const { talk, now, id } = await chosenIn();
      await act(async () => now().switchSession(null));
      await act(async () => now().chooseModel('haiku'));
      await act(async () => now().chooseEffort(null));
      await act(async () => now().switchSession(id));
      expect([now().sessionId, ...shown(now)]).toEqual([id, 'sonnet', 'high']);
      expect(talk.did.opened).toHaveLength(1);
    });

    it('though nothing was sent since', async () => {
      const one = await chosenIn();
      await act(async () => one.now().chooseModel('opus'));
      await act(async () => one.now().chooseEffort(null));
      const { now } = await leftAndBack(one);
      expect(shown(now)).toEqual(['opus', null]);
    });

    it('beside what is chosen before it stands', async () => {
      const { hook, talk } = await chosenIn();
      hook.unmount();
      const { result } = renderHook(() => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, resumeLatest: true } as UseTalkSessionOptions, talk.wire));
      await act(async () => result.current.chooseEffort('low'));
      await act(async () => result.current.start());
      expect(shown(() => result.current)).toEqual(['sonnet', 'low']);
    });

    it('but not with a model that gave way to another in its terminal', async () => {
      const one = await chosenIn();
      await act(async () => { void one.now().send('Go on'); });
      for (const model of ['claude-sonnet-5', 'claude-opus-5']) await act(async () => one.talk.tell({ kind: 'runs-with', runsWith: { mode: null, model } }));
      const { now } = await leftAndBack(one);
      expect(shown(now)).toEqual(['the-persons', null]);
      await act(async () => { void now().send('Go on'); });
      await waitFor(() => expect(one.talk.did.opened).toHaveLength(2));
      expect(one.talk.did.opened[1]!.model).toBeNull();
    });

    it('also where it was cleared in its terminal and is another one since', async () => {
      const { talk, now, id } = await chosenIn();
      talk.relist(id, { terminal: null });
      talk.keep('c-8', {}, { terminal: 'terminal-1', words: 'After the clear' });
      await act(async () => { const sent = now().send('Go on'); talk.begin('Go on'); talk.finish(); await sent; });
      await waitFor(() => expect(now().talk.shows).toBe('c-8'));
      await act(async () => now().switchSession(id));
      await act(async () => now().switchSession('c-8'));
      expect([now().sessionId, ...shown(now)]).toEqual(['c-8', 'sonnet', 'high']);
    });
  });

  it('is no longer said to be the chosen one once another was picked in the terminal', async () => {
    const { talk, now } = await working();
    await act(async () => { talk.finish(); });
    await act(async () => now().chooseModel('opus'));
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    const runsOn = (model: string) => act(async () => talk.tell({ kind: 'runs-with', runsWith: { mode: null, model } }));
    await runsOn('claude-opus-5');
    expect(now().choices.currentModelId).toBe('opus');
    await runsOn('claude-haiku-5');
    expect(now().choices.currentModelId).toBe('the-persons');
  });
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

describe('a conversation of before', () => {
  const said = (number: number, text: string, ended: Ended | null = { kind: 'whole' }) => ({
    turn: turnOf(`turn-${number}`, { ended }),
    line: lineOf(`person-${number}`, { kind: 'person', text, added: null, written: 'at-the-start' }, `turn-${number}`),
  });
  const [one, two] = [said(1, 'Write it down'), said(2, 'And the second', { kind: 'stopped' })];
  const texts = (events: Rows) => events.flatMap((event) => (event.kind === 'user' || event.kind === 'agent' ? [event.text] : []));

  it('is there again from its first line, starts nothing, and goes on by its own id', async () => {
    const talk = standinTalk();
    talk.keep('c-1', { lines: [two.line], turns: [two.turn], earlier: 1 });
    talk.next.before.set(two.line.id, { lines: [one.line, lineOf('w1', saidOf('Done'), 'turn-1')], turns: [one.turn], earlier: 0 });
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(texts(now().events)).toEqual(['Write it down', 'Done', 'And the second']));
    expect(now()).toMatchObject({ status: 'ready', sessionId: 'c-1', isUp: false, error: null });
    expect(notices(now().events)).toEqual(['turn-stopped-before-answer']);
    expect([talk.did.opened, talk.did.ended]).toEqual([[], []]);
    expect(now().sessions).toEqual([expect.objectContaining({ sessionId: 'c-1', title: 'Earlier words' })]);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]!.conversation).toEqual({ kind: 'goes-on', opened: 'c-1', shownIn: 'earlier-c-1', alsoElsewhere: false });
  });

  it('whose agent still runs is joined in the middle of its turn, with the question that waits', async () => {
    const talk = standinTalk();
    talk.keep('c-2', { stands: 'asks', lines: [said(1, 'Write it down').line], turns: [turnOf('turn-1', { ended: null })], asks: [askOf('a1', write())] }, { terminal: 'terminal-9', keepsAsking: true });
    const { now, hook } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(now().pending).not.toBeNull());
    expect(now()).toMatchObject({ status: 'thinking', isUp: true });
    expect(now().talk.terminal).toBe('terminal-9');
    expect(talk.did.held).toEqual([{ terminal: 'terminal-9', limitOfTalk: 'asks-each-write', keepsAsking: true }]);
    await act(async () => now().pending!.resolve(ALLOW_ONCE));
    await waitFor(() => expect(talk.answersTo('a1')).toEqual(['allow-once']));
    hook.unmount();
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-9']));
  });

  it.each(['gone', 'only-read'] as const)('that is %s is never taken up unasked; picked, it is read and says that only a new one can begin', async (goesOn) => {
    const talk = standinTalk();
    talk.keep('c-3', goesOn === 'gone' ? { hasUnheardPast: true } : { lines: [one.line], turns: [one.turn] }, { goesOn });
    const { now } = await panel({ resumeLatest: true }, talk);
    expect(now().events).toEqual([]);
    expect(now().sessions[0]).toMatchObject({ sessionId: 'c-3', cannotGoOn: goesOn });
    await act(async () => now().switchSession('c-3'));
    expect(now().events).toHaveLength(1);
    expect(now().error).toBe(`talk-open:${CANNOT_GO_ON}`);
    await act(async () => now().switchSession(null));
    expect(now()).toMatchObject({ error: null, events: [] });
    expect(talk.did.opened).toEqual([]);
  });

  it('tells of the folder\'s talk while its own start has it in hand', async () => {
    const talk = standinTalk();
    talk.keep('c-3', {});
    let read = () => {};
    talk.next.show = new Promise((resolve) => { read = resolve; });
    const { result } = renderHook(() => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: true } as UseTalkSessionOptions, talk.wire));
    let starts!: Promise<void>;
    await act(async () => { starts = result.current.start(); });
    await waitFor(() => expect(talk.did.shown).toEqual(['c-3']));
    expect(await result.current.readKeptTalk!()).toBe('goesOn');
    await act(async () => { read(); await starts; });
  });

  it('of a job is taken up by that job alone, and none is by two panels', async () => {
    const talk = standinTalk();
    talk.keep('c-4', { lines: [one.line], turns: [one.turn] }, { panel: { kind: 'of-a-job', job: 'jobs/refunds.md' } });
    const other = await panel({ resumeLatest: true }, talk);
    expect(other.now().events).toEqual([]);
    expect(other.now().sessions, 'nor offered to another').toEqual([]);
    const { now } = await panel({ job: 'jobs/refunds.md' }, talk);
    await waitFor(() => expect(now().sessionId).toBe('c-4'));
    expect(openTalks.isOpen('c-4')).toBe(true);
    const second = await panel({ job: 'jobs/refunds.md' }, talk);
    expect(second.now().sessionId).not.toBe('c-4');
    await act(async () => { void second.now().send('A new one'); });
    await waitFor(() => expect(talk.did.opened).toMatchObject([{ panel: { kind: 'of-a-job', job: 'jobs/refunds.md' } }]));
  });

  it('that another panel has open comes with its words where the person picks it, and that one says so', async () => {
    const talk = standinTalk();
    talk.keep('c-5', { lines: [one.line], turns: [one.turn] });
    const held = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(held.now().sessionId).toBe('c-5'));
    const other = await panel({}, talk);
    await act(async () => other.now().switchSession('c-5'));
    expect(other.now().sessionId).toBe('c-5');
    expect(users(other.now().events)).toHaveLength(1);
    await waitFor(() => expect(held.now()).toMatchObject({ status: 'ready', events: [{ kind: 'notice', text: 'talk-went-elsewhere' }] }));
    expect(held.now().sessionId).not.toBe('c-5');
  });

  it('that another panel works on stays there, and the panel that asked keeps its own and says why', async () => {
    const talk = standinTalk();
    talk.keep('c-5', { stands: 'works', turns: [turnOf('turn-1', { ended: null })] }, { terminal: 'terminal-5' });
    const held = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(held.now().sessionId).toBe('c-5'));
    const other = await panel({}, talk);
    const own = other.now().sessionId;
    await act(async () => other.now().switchSession('c-5'));
    expect(other.now().sessionId).toBe(own);
    expect(notices(other.now().events)).toEqual(['talk-at-work-elsewhere']);
    expect(held.now().sessionId).toBe('c-5');
    expect(talk.did.ended).toEqual([]);
  });

  /** A panel whose agent is up and rests in `terminal-1`, and another one beside it. */
  async function restingBeside() {
    const { talk, now, sent } = await working();
    await act(async () => { talk.finish(); await sent; });
    await waitFor(() => expect(now().status).toBe('ready'));
    const id = now().sessionId!;
    talk.keep(id, { turns: [one.turn] });
    talk.keep('c-6', { turns: [one.turn] });
    const other = await panel({}, talk);
    return { talk, id, held: now, other: other.now };
  }

  it('whose agent left what nobody can tell stays there, and no agent is ended', async () => {
    const { talk, id, other } = await restingBeside();
    talk.next.leftRunning = { kind: 'not-known' };
    await act(async () => other().switchSession(id));
    expect(talk.did.ended).toEqual([]);
    expect(notices(other().events)).toEqual(['talk-left-not-known']);
    expect(other().status).toBe('ready');
  });

  it('that rests while another works in the folder stays there, and the reason is that one', async () => {
    const talk = standinTalk();
    talk.keep('c-5', { turns: [one.turn] });
    const props = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, undoableTurns: true, rememberChoices: true, resumeLatest: true } as UseTalkSessionOptions;
    const held = renderHook((shown: UseTalkSessionOptions) => useTalkSession(shown, talk.wire), { initialProps: props });
    await act(async () => held.result.current.start());
    await waitFor(() => expect(held.result.current.sessionId).toBe('c-5'));
    held.rerender({ ...props, folderHeld: true });
    const { now } = await panel({}, talk);
    await act(async () => now().switchSession('c-5'));
    expect(notices(now().events)).toEqual(['talk-folder-held']);
  });

  it('takes no words while the other panel is asked for it, and the last pick counts', async () => {
    const { talk, id, held, other } = await restingBeside();
    let tell = () => {};
    const told = new Promise<void>((resolve) => { tell = resolve; });
    const { leftRunning } = talk.wire;
    talk.wire.leftRunning = async (terminal) => { if (terminal === 'terminal-1') await told; return leftRunning(terminal); };
    let first!: Promise<void>;
    await act(async () => { first = other().switchSession(id); });
    expect(other().status).toBe('starting');
    expect(await other().send('To nobody')).toBe(false);
    await act(async () => other().switchSession('c-6'));
    await act(async () => { tell(); await first; });
    expect(other()).toMatchObject({ sessionId: 'c-6', status: 'ready' });
    expect(held().sessionId).toBe(id);
    expect(talk.did).toMatchObject({ ended: [], opened: [expect.anything()] });
  });

  it('whose agent runs is ended where the panel leaves it while it is taken up', async () => {
    const talk = standinTalk();
    talk.keep('c-7', { stands: 'works', turns: [turnOf('turn-1', { ended: null })] }, { terminal: 'terminal-of-before' });
    let goOn = () => {};
    const waits = new Promise<void>((resolve) => { goOn = resolve; });
    const { show } = talk.wire;
    talk.wire.show = async (...of) => { await waits; return show(...of); };
    const hook = renderHook(() => useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: true } as UseTalkSessionOptions, talk.wire));
    await act(async () => { void hook.result.current.start(); });
    expect(hook.result.current.talk!.isRejoining).toBe(true);
    await act(async () => { void hook.result.current.switchSession(null); });
    await act(async () => goOn());
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-of-before']));
    expect(hook.result.current.talk!.isRejoining).toBe(false);
  });

  describe('whose agent runs while no panel has it open', () => {
    const running = (id: string, terminal: string) => [id, { stands: 'works', turns: [turnOf('turn-1', { ended: null })] }, { terminal }] satisfies Parameters<StandinTalk['keep']>;
    const told = (events: Rows) => events.flatMap((event) => (event.kind === 'notice' && event.text === 'talk-unseen-ended' ? [event.detail] : []));

    it('is ended before a panel that takes up nothing can begin its own, and named', async () => {
      const talk = standinTalk();
      talk.keep(...running('c-8', 'terminal-8'));
      const { now } = await panel({}, talk);
      await waitFor(() => expect(now().status).toBe('ready'));
      expect(talk.did.ended).toEqual(['terminal-8']);
      expect(told(now().events)).toEqual(['Earlier words']);
    });

    it('is not called ended where it could not be ended', async () => {
      const talk = standinTalk();
      talk.keep(...running('c-8', 'terminal-8'));
      talk.wire.end = () => Promise.reject(new Error('it stays'));
      const { now } = await panel({}, talk);
      await waitFor(() => expect(now().status).toBe('ready'));
      expect(told(now().events)).toEqual([]);
    });

    it('is ended where New chat came while the conversations were read', async () => {
      const talk = standinTalk();
      talk.keep(...running('c-8', 'terminal-8'));
      let goOn = () => {};
      const waits = new Promise<void>((resolve) => { goOn = resolve; });
      const { list } = talk.wire;
      talk.wire.list = async (of) => { await waits; return list(of); };
      const props = { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: true } as UseTalkSessionOptions;
      const { result } = renderHook(() => useTalkSession(props, talk.wire));
      await act(async () => { void result.current.start(); });
      await act(async () => { void result.current.switchSession(null); });
      await act(async () => goOn());
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(talk.did.ended).toEqual(['terminal-8']);
      expect(result.current.sessionId).not.toBe('c-8');
    });

    it('is shown before a later one at rest, and says what an end took with it', async () => {
      const talk = standinTalk();
      talk.keep('c-9', { lines: [one.line], turns: [one.turn] });
      talk.keep(...running('c-8', 'terminal-8'));
      talk.keep(...running('c-7', 'terminal-7'));
      talk.next.leftRunning = { kind: 'commands', names: ['vite'] };
      const onWorkEnded = vi.fn();
      const { now } = await panel({ resumeLatest: true, onWorkEnded }, talk);
      await waitFor(() => expect(now().sessionId).toBe('c-8'));
      expect(now().talk!.terminal).toBe('terminal-8');
      expect([talk.did.ended, onWorkEnded.mock.calls]).toEqual([['terminal-7'], [[true]]]);
    });

    it('is told on show while an answer is written beside it, and its end leaves the conversation as it stands', async () => {
      const talk = standinTalk();
      talk.next.leftRunning = { kind: 'commands', names: ['vite'] };
      talk.keep(...running('c-8', 'terminal-8'));
      const { now } = await panel({ resumeLatest: true, isFolderWanted: true }, talk);
      await waitFor(() => expect(now().staysFor).toMatchObject({ work: 'running', commands: ['vite'] }));
      expect(talk.did.ended).toEqual([]);
      const rows = now().events.length;
      await act(async () => now().staysFor!.end());
      expect(talk.did.ended).toEqual(['terminal-8']);
      expect(now()).toMatchObject({ status: 'ready', sessionId: 'c-8', staysFor: null });
      expect(now().events).toHaveLength(rows);
    });

    it('is ended once where its own panel is ending it, and not told of as unseen', async () => {
      const { talk, now, hook } = await working();
      const at = now().talk!.terminal!;
      talk.keep(...running('c-8', at));
      const { end } = talk.wire;
      let goOn = () => {};
      const waits = new Promise<void>((resolve) => { goOn = resolve; });
      talk.wire.end = async (terminal) => { await waits; return end(terminal); };
      hook.unmount();
      const next = await panel({}, talk);
      await act(async () => goOn());
      await waitFor(() => expect(next.now().status).toBe('ready'));
      expect(talk.did.ended).toEqual([at]);
      expect(told(next.now().events)).toEqual([]);
    });

    it('is left alone where a panel has its terminal open under the id of before it was cleared', async () => {
      const talk = standinTalk();
      const { now, hook } = await working();
      const at = now().talk!.terminal!;
      talk.keep(...running('cleared-into', at));
      const other = await panel({}, talk);
      await waitFor(() => expect(other.now().status).toBe('ready'));
      expect(talk.did.ended).toEqual([]);
      hook.unmount();
    });
  });

  it('is taken up once where the panel was put back at once', async () => {
    const talk = standinTalk();
    talk.keep('c-5', { lines: [one.line], turns: [one.turn] });
    const { result } = renderHook(() => {
      const session = useTalkSession({ runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: ROOT, resumeLatest: true } as UseTalkSessionOptions, talk.wire);
      const { start } = session;
      useEffect(() => void start(), [start]);
      return session;
    }, { reactStrictMode: true });
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', sessionId: 'c-5' }));
    expect(texts(result.current.events)).toEqual(['Write it down']);
  });

  it('says that the answer was cut off where Atlas ended in its middle', async () => {
    const talk = standinTalk();
    const cut = said(1, 'Write it down', { kind: 'not-told' });
    talk.keep('c-6', { lines: [cut.line, lineOf('w1', saidOf('I begin'), 'turn-1')], turns: [cut.turn] });
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(texts(now().events)).toEqual(['Write it down', 'I begin']));
    expect(notices(now().events)).toEqual(['turn-cut-off']);
  });

  it.each([
    ['folder-left-the-list', 'turn-folder-left'],
    ['no-such-model', 'turn-without-model'],
    ['server', 'turn-failed'],
  ] as const)('says under the answer why it failed, also where nobody saw it end: %s', async (by, notice) => {
    const talk = standinTalk();
    const failed = said(1, 'Write it down', { kind: 'failed', by });
    talk.keep(`c-${by}`, { lines: [failed.line, lineOf('w1', saidOf('I begin'), 'turn-1')], turns: [failed.turn] });
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(texts(now().events)).toEqual(['Write it down', 'I begin']));
    expect(notices(now().events)).toEqual([notice]);
  });

  it('does not say so while its agent still runs', async () => {
    const talk = standinTalk();
    const cut = said(1, 'Write it down', { kind: 'not-told' });
    talk.keep('c-7', { stands: 'answered', lines: [cut.line], turns: [cut.turn] }, { terminal: 'terminal-9' });
    const { now } = await panel({ resumeLatest: true }, talk);
    await waitFor(() => expect(texts(now().events)).toEqual(['Write it down']));
    expect(notices(now().events)).toEqual([]);
  });

  it('goes on by its first id however often its agent ended', async () => {
    const { talk, now } = await ended();
    const first = talk.did.opened[0]!.id;
    for (const [run, text] of ['Again', 'And again'].entries()) {
      let sent!: Promise<boolean>;
      await act(async () => { sent = now().send(text); });
      await waitFor(() => expect(talk.did.opened).toHaveLength(run + 2));
      expect(talk.did.opened.at(-1)!.conversation).toEqual({ kind: 'goes-on', opened: first, shownIn: `terminal-${run + 1}`, alsoElsewhere: false });
      await act(async () => talk.begin(text, 'at-the-start'));
      await act(async () => { talk.finish(); await sent; talk.tell({ kind: 'stands', stands: 'ended' }); });
      await waitFor(() => expect(now().isUp).toBe(false));
    }
  });

  it('that was cleared in its terminal is another one in the list, and the first can be opened again', async () => {
    const { talk, now, sent } = await working();
    const first = talk.did.opened[0]!.id;
    expect(now().talk.shows).toBe(first);
    talk.relist(first, { terminal: null });
    talk.keep('c-8', {}, { terminal: 'terminal-1', words: 'After the clear' });
    await act(async () => { talk.finish(); await sent; });
    await waitFor(() => expect(now().talk.shows).toBe('c-8'));
    expect(openTalks.isOpen('c-8')).toBe(true);
    expect(now().sessions.map(({ sessionId }) => sessionId)).toEqual([first, 'c-8']);
    await act(async () => now().switchSession(first));
    expect(now()).toMatchObject({ sessionId: first, talk: { shows: first } });
    expect(talk.did.shown).toEqual([first]);
    expect(openTalks.isOpen('c-8')).toBe(false);
  });

  it('says once that its line could not be written', async () => {
    const { talk, now, sent } = await working();
    talk.relist(talk.did.opened[0]!.id, { isKept: false });
    await act(async () => { talk.finish(); await sent; });
    await waitFor(() => expect(notices(now().events)).toEqual(['talk-not-kept']));
    await act(async () => { void now().send('Again'); });
    await act(async () => { talk.begin('Again'); talk.finish(); });
    await waitFor(() => expect(users(now().events)).toHaveLength(2));
    expect(notices(now().events)).toEqual(['talk-not-kept']);
  });

  it('that a page takes up in the middle of a turn offers no more than the turn may do', async () => {
    const offersFor = async (limit: 'follows' | 'asks-each-write') => {
      const talk = standinTalk();
      talk.next.limit = limit;
      const lasting = { kind: 'mode', mode: 'acceptEdits', lasts: 'this-session' } as const;
      talk.keep(`c-${limit}`, { stands: 'asks', lines: [said(1, 'Write it down').line], turns: [turnOf('turn-1', { ended: null })], asks: [askOf('a1', write(), { offers: [lasting] })] }, { terminal: 'terminal-9' });
      const { now } = await panel({ resumeLatest: true }, talk);
      await waitFor(() => expect(now().pending).not.toBeNull());
      return now().pending!.offer;
    };
    expect(await offersFor('follows')).toMatchObject({ mode: 'acceptEdits' });
    expect(await offersFor('asks-each-write')).toBeUndefined();
  });

  it.each([[true, 'plan'], [false, 'the-persons'], [null, 'the-persons']] as const)('whose agent planned (%s) when it last said so goes on in the mode %s', async (plans, mode) => {
    const talk = standinTalk();
    talk.keep('c-9', { lines: [one.line], turns: [one.turn] }, { plans });
    const { now } = await panel({ resumeLatest: true }, talk);
    expect(now().choices.currentModeId).toBe(mode);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toMatchObject([{ mode }]));
  });

  it('that runs in another terminal too goes on here only once the person wants that', async () => {
    const talk = standinTalk();
    talk.keep('c-10', { lines: [one.line], turns: [one.turn] });
    const { now } = await panel({ resumeLatest: true }, talk);
    talk.next.open = { kind: 'refused', why: RUNS_ELSEWHERE };
    await act(async () => { await now().send('Go on'); });
    expect(now().error).toBe(`talk-open:${RUNS_ELSEWHERE}`);
    await act(async () => { now().talk.goOnHereToo(); await now().retry(); });
    expect(now()).toMatchObject({ error: null, sessionId: 'c-10' });
    expect(talk.did.opened, 'nothing goes out unasked').toHaveLength(1);
    await act(async () => { void now().send('Go on'); });
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    expect(talk.did.opened.map(({ conversation }) => conversation)).toMatchObject([{ alsoElsewhere: false }, { alsoElsewhere: true }]);
  });

  it('says where the list could not be read whole', async () => {
    const talk = standinTalk();
    talk.next.isListWhole = false;
    const { now } = await panel({}, talk);
    expect(now().sessionsUnreadable).toBe(true);
  });
});
