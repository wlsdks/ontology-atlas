/** What the panel shows of the hand its agent has in the person's apps, over the talk. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, openPanel, PANEL, press, resetPanel, stands, waitFor, working, type PanelProps } from '@/tests/helpers/panel-over-talk';
import { TURN_SILENCE_LIMIT_MS } from '@/features/agent-talk/model/turn-liveness';
import type { HandAtWork, HandAsk, HandRecord } from '@/features/mac-hand';
import type { HandState } from '@/features/mac-hand/model/fold-hand-state';
import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { TalkUnderHead } from '@/shared/ui/agent-dock/talk-head';

import { AgentTalkPanel } from './AgentTalkPanel';

const hand = vi.hoisted(() => ({ state: null as unknown, tell: null as (() => void) | null, stops: [] as string[], stopped: () => {} }));
vi.mock('@/features/mac-hand/model/use-hand-state', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (tell: () => void) => { hand.tell = tell; return () => {}; };
  return { useHandState: () => useSyncExternalStore(subscribe, () => hand.state), useIsHandOffered: () => true };
});
vi.mock('@/shared/lib/atlas-client/act', async (original) => {
  const real = await original<typeof import('@/shared/lib/atlas-client/act')>();
  const offerAndPress = (name: string, input: never) => (name === 'hand_go_on' ? Promise.resolve({ kind: 'ok', value: [{ kind: 'done', did: { send: true } }] }) : real.offerAndPress(name as never, input));
  return { ...real, offerAndPress };
});
vi.mock('@/features/mac-hand/model/use-hand-press', async (original) => ({
  ...(await original<object>()),
  stopHand: (conversation: string) => { hand.stops.push(conversation); return new Promise<void>((resolve) => { hand.stopped = resolve; }); },
}));

const NOTHING: HandState = { isOffered: true, switch: { isOn: true, isKept: true, stopped: null }, isListAddedTo: true, trouble: null, picks: [], asks: [], atWork: [], records: [] };
const APP = { id: 'com.example.lists', name: 'Lists' };
const AT = '2026-12-27T00:00:00.000Z';
const asks = (conversation: string): HandAsk => ({ id: 'ask-1', conversation, app: APP, agent: 'Claude Code', unknownSignerPlace: null, runsCode: false, askedAt: AT, alsoRead: null });
const works = (conversation: string, waits: HandAtWork['waits'] = 'nothing'): HandAtWork => ({
  conversation, app: APP, beganAt: AT, lastActAt: AT, waits, isStopped: false, isTurnOpen: true, steps: [{ n: 1, act: 'press', part: 'Add', text: null, became: 'changed', what: null }],
});
const tells = (change: Partial<HandState>) => act(async () => { hand.state = { ...(hand.state as HandState), ...change }; hand.tell?.(); });

/** A panel whose agent works; the hand knows its conversation by the id it was opened with. */
async function withHand(props: Partial<PanelProps> = {}) {
  const shown = await working('Put milk on the list.', props);
  return { ...shown, conversation: shown.talk.did.opened[0]!.id };
}

beforeEach(() => { hand.state = NOTHING; });
afterEach(async () => { await resetPanel(); hand.stops = []; });

it('asks before an app is used, in the conversation that wants it and in no other', async () => {
  const { conversation } = await withHand();
  await tells({ asks: [asks('another')] });
  expect(screen.queryByTestId('mac-hand-ask')).toBeNull();
  await tells({ asks: [asks(conversation)] });
  expect(await screen.findByTestId('mac-hand-ask')).toBeInTheDocument();
});

it('stops the hand first and then the turn', async () => {
  const { talk, conversation } = await withHand();
  await tells({ atWork: [works(conversation)] });
  fireEvent.click(await screen.findByTestId('mac-hand-stop'));
  await waitFor(() => expect(hand.stops).toEqual([conversation]));
  expect(talk.did.stopped).toEqual([]);
  await act(async () => hand.stopped());
  await waitFor(() => expect(talk.did.stopped).toHaveLength(1));
  await stands('ready');
});

it('lets a stopped hand go on, but not where the Stop ends the turn', async () => {
  const { conversation } = await withHand();
  const stopped = { atWork: [{ ...works(conversation), isStopped: true }] };
  await tells(stopped);
  expect(await screen.findByTestId('mac-hand-go-on')).toBeInTheDocument();
  await tells({ atWork: [works(conversation)] });
  expect(screen.queryByTestId('mac-hand-go-on')).toBeNull();
  fireEvent.click(screen.getByTestId('mac-hand-stop'));
  await tells(stopped);
  expect(screen.getByTestId('mac-hand-strip')).toHaveAttribute('data-stopped');
  expect(screen.queryByTestId('mac-hand-go-on')).toBeNull();
  await act(async () => hand.stopped());
  await stands('ready');
});

describe('the line that lets a stopped agent go on', () => {
  const LINE = 'sent.goOn';
  /** The person has let it go on in the turn that is still open. */
  async function wentOn() {
    const shown = await withHand();
    await tells({ atWork: [{ ...works(shown.conversation), isStopped: true }] });
    await act(async () => fireEvent.click(await screen.findByTestId('mac-hand-go-on')));
    await tells({ atWork: [works(shown.conversation)] });
    return shown;
  }
  const settles = async () => {
    await stands('ready');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  };
  const call = (text: string) => ({ given: null, returned: { text, shows: { kind: 'all' as const } } });

  it('is sent once the turn it was told to stop in is over', async () => {
    const { claude, talk } = await wentOn();
    // A call that was refused for the stop before it is no use of the hand.
    talk.next.step.set('look-0', call('stopped_by_person\nThe person stopped you.'));
    await inTalk(() => talk.add('look-0', did({ tool: 'mcp__atlas-hand__look', does: 'other' })));
    expect(claude.asked).toHaveLength(1);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(claude.asked.at(-1)).toBe(LINE));
  });

  it('is dropped by a Stop', async () => {
    const { claude } = await wentOn();
    fireEvent.click(screen.getByTestId('mac-hand-stop'));
    await act(async () => hand.stopped());
    await settles();
    expect(claude.asked).toHaveLength(1);
  });

  it('is dropped by a Stop whose turn ends before the agent hears of it', async () => {
    const { claude } = await wentOn();
    fireEvent.click(screen.getByTestId('mac-hand-stop'));
    await inTalk(() => claude.finish());
    await settles();
    expect(claude.asked).toHaveLength(1);
    await act(async () => hand.stopped());
  });

  it('is dropped by a Stop in the terminal', async () => {
    const { claude } = await wentOn();
    await inTalk(() => claude.finish({ kind: 'stopped' }));
    await settles();
    expect(claude.asked).toHaveLength(1);
  });

  it('is dropped by Off, also once the hand is on again', async () => {
    const { claude } = await wentOn();
    await tells({ switch: { isOn: false, isKept: true, stopped: null } });
    await tells({ switch: { isOn: true, isKept: true, stopped: null } });
    await inTalk(() => claude.finish());
    await settles();
    expect(claude.asked).toHaveLength(1);
  });

  it('is dropped by a message of the person', async () => {
    const { claude } = await wentOn();
    press('Leave it.');
    await waitFor(() => expect(claude.asked).toHaveLength(2));
    await inTalk(() => claude.finish());
    await inTalk(() => claude.finish());
    await settles();
    expect(claude.asked.slice(1)).toEqual(['Leave it.']);
  });

  it('is dropped where the agent has used the hand again by itself', async () => {
    const { claude, talk } = await wentOn();
    talk.next.step.set('look-1', call('looked\n1 Button "Send"'));
    await inTalk(() => talk.add('look-1', did({ tool: 'mcp__atlas-hand__look', does: 'other' })));
    await inTalk(() => claude.finish());
    await settles();
    expect(claude.asked).toHaveLength(1);
  });
});

it('says that the hand is off only where the agent wanted an app, and leaves the turn its own Stop', async () => {
  const { talk, conversation } = await withHand();
  await tells({ switch: { isOn: false, isKept: true, stopped: null }, atWork: [works(conversation)] });
  expect(screen.queryByTestId('mac-hand-strip')).toBeNull();
  expect(screen.queryByTestId('mac-hand-off')).toBeNull();
  await inTalk(() => talk.add('look-1', did({ tool: 'mcp__atlas-hand__look', does: 'other' })));
  expect(await screen.findByTestId('mac-hand-off')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'stop' })).toBeInTheDocument();
  await tells({ switch: { isOn: true, isKept: true, stopped: null } });
  expect(screen.queryByTestId('mac-hand-off')).toBeNull();
  expect(screen.getByTestId('mac-hand-strip')).toBeInTheDocument();
});

describe('the line that says the agent went quiet', () => {
  it.each<[string, (conversation: string) => Partial<HandState>, boolean]>([
    ['stays away while the person is asked about an app', (of) => ({ asks: [asks(of)] }), false],
    ['stays away while the hand waits for the person', (of) => ({ atWork: [works(of, 'front')] }), false],
    ['comes where the hand waits for nobody', (of) => ({ atWork: [works(of)] }), true],
  ])('%s', async (_, told, isShown) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { conversation } = await withHand();
      await tells(told(conversation));
      await act(async () => vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000));
      expect(screen.queryByTestId('talk-turn-silent') !== null).toBe(isShown);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('puts the record under the turn whose call names it', async () => {
  const { talk, claude, conversation } = await withHand();
  talk.next.step.set('press-1', { given: null, returned: { text: 'pressed\natlas-record: 7f', shows: { kind: 'all' } } });
  await inTalk(() => talk.add('press-1', did({ tool: 'mcp__atlas-hand__press', does: 'other' })));
  const record: HandRecord = { id: '7f', conversation, app: APP, startedAt: AT, tookMs: 900, steps: works(conversation).steps, ending: { kind: 'shown', what: 'Milk', within: 'Lists' }, readAt: AT, seen: null };
  await tells({ records: [record] });
  await inTalk(() => claude.finish());
  expect(await screen.findByTestId('mac-hand-record')).toBeInTheDocument();
});

it.each<[string, Partial<PanelProps>]>([
  ['a repair', { fixId: 'fix-1' }],
  ['a job that is taught', { job: 'jobs/refund' }],
])('begins the agent of %s without the hand', async (_, props) => {
  const { talk } = await working('Go.', props);
  expect(talk.did.opened[0]).toMatchObject({ mayHaveHand: false });
});

describe('what is said of where a message goes', () => {
  const NOTE = 'note:{"runtime":"Claude Code"}';

  it('names what Atlas keeps of Mac apps, over the box and in the menu of who answers', async () => {
    newClaude();
    render(
      <TalkUnderHead title="Folder chat" name="Moru" agent="Claude Code" closeLabel="Close" closeTestId="close" onClose={() => {}}>
        <AgentTalkPanel {...PANEL} />
      </TalkUnderHead>,
    );
    expect(await screen.findByTestId('talk-runtime')).toHaveAccessibleDescription(NOTE);
    expect(screen.getByTestId('talk-sentence')).toHaveTextContent(NOTE);
  });

  it('does so where the panel has no head either', async () => {
    await openPanel();
    expect(screen.getByTestId('agent-connection-note')).toHaveTextContent(NOTE);
  });
});
