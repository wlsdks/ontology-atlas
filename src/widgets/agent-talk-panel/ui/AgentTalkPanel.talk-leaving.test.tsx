/** A conversation over the talk whose screen is left: what stays, what ends, what waits for its folder, and what the person is asked first. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, talkNow, waitFor } from '@/tests/helpers/panel-over-talk';
import type { ClaudeInTalk } from '@/tests/helpers/claude-in-talk';
import { lineOf, ran, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import type { SendBecame } from '@/features/agent-talk/model/talk/talk-contract';
import { TURN_STOP_GRACE_MS } from '@/features/agent-talk/model/talk/use-talk-session';
import { ToastProvider } from '@/shared/ui';

import { keptPanels } from '../model/kept-panels';
import { AgentTalkPanel } from './AgentTalkPanel';
import { AgentTalkPanelKeeper } from './AgentTalkPanelKeeper';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const PROJECT = 'project:/vault:claude-acp';
const LIBRARY = 'library:/vault:claude-acp';
const TEN_MINUTES = 10 * 60_000;

function App({ seat, vaultRoot = '/vault', chosen = null, kept, goesOn = false }: { seat: string | null; vaultRoot?: string; chosen?: { slug: string; label: string } | null; kept?: boolean; goesOn?: boolean }) {
  return (
    <ToastProvider>
      <AgentTalkPanelKeeper />
      {seat && <AgentTalkPanel key={seat} keepKey={seat} kept={kept} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={vaultRoot} selectedConcept={chosen} mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={goesOn} />}
    </ToastProvider>
  );
}

/** Lets every promise and effect a change set off run out, where the claim is that nothing happens. */
const settled = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const seated = () => screen.getAllByTestId('agent-talk-panel').find((each) => !each.closest('[data-kept-agent-parking]'))!;
const stands = (status: string) => waitFor(() => expect(seated()).toHaveAttribute('data-talk-status', status));
const send = (text: string) => {
  fireEvent.change(within(seated()).getByRole('textbox'), { target: { value: text } });
  fireEvent.click(within(seated()).getByTestId('talk-send'));
};
const keys = () => keptPanels.read().map(({ key }) => key);
const ends = () => talkNow.claude!.talk.did.ended.length;
const saidEnded = () => screen.queryAllByText(/^leaving\.ended/).length;
const question = () => screen.queryByTestId('talk-leave-question');
const newChat = async () => {
  fireEvent.click(within(seated()).getByTestId('talk-new'));
  await settled();
};

async function atWork(app = <App seat={PROJECT} />) {
  const claude = newClaude();
  const view = render(app);
  await stands('ready');
  send('Run the checks.');
  await waitFor(() => expect(claude.asked).toEqual(['Run the checks.']));
  await stands('thinking');
  return { claude, talk: claude.talk, view };
}
async function atRest(app?: Parameters<typeof atWork>[0]) {
  const opened = await atWork(app);
  await inTalk(() => opened.claude.finish());
  await stands('ready');
  return opened;
}
/** What Atlas reads of the processes under the terminal: the names of commands, nothing, or that it cannot tell. */
type Runs = readonly string[] | 'nothing' | 'not-known';
const runs = (claude: ClaudeInTalk, what: Runs) => {
  claude.talk.next.leftRunning = what === 'nothing' || what === 'not-known' ? { kind: what } : { kind: 'commands', names: [...what] };
};
const SERVER = ['vite'];
async function atRestBeside(what: Runs, app?: Parameters<typeof atWork>[0]) {
  const opened = await atWork(app);
  runs(opened.claude, what);
  await inTalk(() => opened.claude.finish());
  await stands('ready');
  await settled();
  return opened;
}
/** The app looks again at what runs every few seconds. */
const lookAgain = async () => {
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  await settled();
};
const asks = ({ talk }: Awaited<ReturnType<typeof atRest>>, id = 'a') => inTalk(() => talk.ask(id, { kind: 'write', file: '/somewhere/else.md', text: 'x', others: [] }));

afterEach(async () => {
  vi.useRealTimers();
  await resetPanel();
  // After the panels are gone: one that goes may say what ended with it.
  toast.dismiss();
});

describe('a conversation at rest whose screen is left', () => {
  it('ends at once where nothing of it runs, and says nothing', async () => {
    const { view } = await atRest();
    view.rerender(<App seat={null} />);
    await settled();
    expect([ends(), keys(), saidEnded()]).toEqual([1, [], 0]);
  });

  it.each([['a command of it runs', SERVER], ['nobody can tell what runs', 'not-known']] as const)('stays while %s, and ends in silence once nothing does', async (_when, what) => {
    const { claude, view } = await atRestBeside(what);
    vi.useFakeTimers();
    view.rerender(<App seat={null} />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(3 * TEN_MINUTES));
    expect(ends(), 'an end would take the command with it').toBe(0);
    view.rerender(<App seat={PROJECT} />);
    await settled();
    expect(seated()).toHaveTextContent('Run the checks.');
    expect(claude.asksToOpen, 'the same terminal').toBe(1);
    view.rerender(<App seat={null} />);
    await settled();
    runs(claude, 'nothing');
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES));
    await settled();
    expect([ends(), keys(), saidEnded()]).toEqual([1, [], 0]);
  });

  it('leaves nothing behind where its program died in the middle of a turn', async () => {
    const { claude, view } = await atWork();
    await inTalk(() => claude.dies());
    await stands('error');
    view.rerender(<App seat={null} />);
    await settled();
    expect(keys()).toEqual([]);
  });
});

it('says beside Send, as the person returns, the model that the conversation ran with, and runs with it again', async () => {
  const { talk, view } = await atRest();
  fireEvent.click(screen.getByTestId('talk-runtime'));
  fireEvent.click(await screen.findByRole('option', { name: /Sonnet/ }));
  view.rerender(<App seat={null} />);
  await waitFor(() => expect(keys()).toEqual([]));
  view.rerender(<App seat={PROJECT} goesOn />);
  await stands('ready');
  expect(screen.getByTestId('talk-runtime')).toHaveTextContent('Sonnet');
  send('Go on.');
  await waitFor(() => expect(talk.did.opened).toHaveLength(2));
  expect(talk.did.opened[1]).toMatchObject({ model: 'sonnet', conversation: { kind: 'goes-on' } });
});

it('a conversation of another folder starts beside one at work, which goes on', async () => {
  const { claude, view } = await atWork();
  view.rerender(<App seat="project:/other:claude-acp" vaultRoot="/other" />);
  await stands('ready');
  send('And here?');
  await waitFor(() => expect(claude.asksToOpen).toBe(2));
  expect(ends()).toBe(0);
});

describe('a conversation of another screen in the same folder', () => {
  it('says that an answer is written there, holds what is sent in sight, and sends it once when it is free', async () => {
    const { claude, view } = await atWork();
    view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderBusy');
    send('Which pages are stale?');
    expect(await screen.findByTestId('talk-starting-held')).toHaveTextContent('Which pages are stale?');
    expect(within(seated()).getByTestId('talk-turn-tail-now')).toHaveTextContent('sendWhenFree');
    await settled();
    expect([claude.asked, claude.asksToOpen]).toEqual([['Run the checks.'], 1]);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(claude.asked).toEqual(['Run the checks.', 'Which pages are stale?']));
    await settled();
    expect([claude.asked.length, ends(), keys()]).toEqual([2, 1, [LIBRARY]]);
  });

  it('gives a message that waits back to the box at a press', async () => {
    const { view } = await atWork();
    view.rerender(<App seat={LIBRARY} />);
    await screen.findByTestId('talk-folder-busy');
    send('Which pages are stale?');
    fireEvent.click(await screen.findByTestId('talk-starting-take-back'));
    expect(within(seated()).getByRole('textbox')).toHaveValue('Which pages are stale?');
    expect(screen.queryByTestId('talk-starting-held')).toBeNull();
  });

  it('waits too where its own terminal is open already', async () => {
    const { claude } = await atRest();
    const CHECK = 'map-question:/vault:claude-acp';
    act(() => keptPanels.seat(CHECK, { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', resumeLatest: false, sessionEnabled: false }));
    await settled();
    act(() => {
      keptPanels.busyReporter(CHECK)(true, false, true, () => {});
      keptPanels.leave(CHECK);
    });
    expect(await within(seated()).findByTestId('talk-folder-busy')).toHaveTextContent('folderBusy');
    send('Which pages are stale?');
    await settled();
    expect(claude.asked).toEqual(['Run the checks.']);
    act(() => keptPanels.busyReporter(CHECK)(false));
    await waitFor(() => expect(claude.asked).toEqual(['Run the checks.', 'Which pages are stale?']));
    expect(claude.asksToOpen, 'its own terminal').toBe(1);
  });

  it('finishes a turn that no other screen keeps when a kept one begins to wait, and only then gives way', async () => {
    const claude = newClaude();
    keptPanels.seat(PROJECT, { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', resumeLatest: false });
    const report = keptPanels.busyReporter(PROJECT);
    act(() => report(true, false, false, vi.fn()));
    keptPanels.leave(PROJECT);
    render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />);
    await stands('ready');
    send('Why is this area grey?');
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    act(() => report(true, false, false, vi.fn(), true));
    expect(screen.queryByTestId('talk-folder-busy')).toBeNull();
    await inTalk(() => claude.finish());
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderWaiting');
  });

  it.each([[SERVER, 'folderRunning', 'vite'], ['not-known', 'folderPerhaps', 'folderPerhaps']] as const)('names what runs there, no more than Atlas knows (%s), and starts at its Stop', async (what, says, name) => {
    const { view } = await atRestBeside(what);
    view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent(says);
    expect(screen.getByTestId('talk-folder-busy')).toHaveTextContent(name);
    await settled();
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByTestId('talk-folder-busy-stop'));
    await waitFor(() => expect(screen.queryByTestId('talk-folder-busy')).toBeNull());
    expect([ends(), keys(), saidEnded()]).toEqual([1, [LIBRARY], 0]);
  });

  it('starts by itself within seconds of the end of that command', async () => {
    const { claude, view } = await atRestBeside(SERVER);
    vi.useFakeTimers();
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    expect(screen.getByTestId('talk-folder-busy')).toHaveTextContent('folderRunning');
    runs(claude, 'nothing');
    await lookAgain();
    expect(screen.queryByTestId('talk-folder-busy')).toBeNull();
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
  });

  it('says next that a command runs where the answer it waited for left one', async () => {
    const { claude, view } = await atWork();
    view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderBusy');
    runs(claude, SERVER);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(screen.getByTestId('talk-folder-busy')).toHaveTextContent('folderRunning'));
    expect(ends()).toBe(0);
  });
});

describe('a conversation left while its card waits', () => {
  async function leftOnItsCard() {
    const opened = await atWork();
    await asks(opened);
    await screen.findByTestId('talk-permission-card');
    opened.view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderWaiting');
    return opened;
  }

  it('stays unanswered and alive, and its card is there for the person who returns', async () => {
    const { talk, view } = await leftOnItsCard();
    await settled();
    expect([talk.did.answers, ends(), keys()]).toEqual([[], 0, [PROJECT, LIBRARY]]);
    view.rerender(<App seat={PROJECT} />);
    fireEvent.click(await screen.findByTestId('talk-permission-allow'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('runs its turn to the end once it is answered, and only then gives way', async () => {
    const { claude, talk } = await leftOnItsCard();
    await inTalk(() => talk.tell({ kind: 'ask-over', id: 'a' }, { kind: 'stands', stands: 'works' }));
    await waitFor(() => expect(screen.getByTestId('talk-folder-busy')).toHaveTextContent('folderBusy'));
    await settled();
    expect(ends()).toBe(0);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(screen.queryByTestId('talk-folder-busy')).toBeNull());
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
  });

  it('is refused and ended by the Stop of the next one', async () => {
    const { talk } = await leftOnItsCard();
    fireEvent.click(screen.getByTestId('talk-folder-busy-stop'));
    await waitFor(() => expect(screen.queryByTestId('talk-folder-busy')).toBeNull());
    expect(talk.answersTo('a')).toEqual(['refuse']);
    await waitFor(() => expect([ends(), keys()]).toEqual([1, [LIBRARY]]));
  });

  it('is ended after the grace where Claude Code does not stop', async () => {
    const { claude } = await leftOnItsCard();
    claude.wire.stop = async () => ({ kind: 'done' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('talk-folder-busy-stop'));
    await act(() => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS - 1));
    expect(ends(), 'it has its grace').toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await settled();
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
  });
});

describe('the chat at rest beside a command it left', () => {
  const line = () => screen.queryByTestId('talk-command-left');

  it('names it until it has ended', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { claude } = await atRestBeside(SERVER);
    await waitFor(() => expect(line()).toHaveTextContent('commandLeft'));
    expect(line()).toHaveTextContent('vite');
    runs(claude, 'nothing');
    await lookAgain();
    expect(line()).toBeNull();
  });

  it.each(['nothing', 'not-known'] as const)('says nothing where the answer is %s', async (what) => {
    await atRestBeside(what);
    expect(line()).toBeNull();
  });

  it('says on the row of a command left at Stop that it runs, and that it was stopped only once it is over', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { claude, talk } = await atWork();
    const outcome = () => document.querySelector('[data-talk-entry="tool"]')?.getAttribute('data-tool-outcome');
    await inTalk(() => talk.add('c1', ran('sleep 90', 'runs', 0, null)));
    await waitFor(() => expect(outcome()).toBe('running'));
    runs(claude, ['sleep']);
    fireEvent.click(screen.getByTestId('talk-stop'));
    await stands('ready');
    await waitFor(() => expect(line()).toHaveTextContent('sleep'));
    expect(outcome()).toBe('running');
    runs(claude, 'nothing');
    await lookAgain();
    expect(outcome()).toBe('cancelled');
  });

  it('ends it at a press of Stop, and goes on in the same conversation', async () => {
    const { claude, talk } = await atRestBeside(SERVER);
    fireEvent.click(await screen.findByTestId('talk-command-left-stop'));
    runs(claude, 'nothing');
    await waitFor(() => expect(ends()).toBe(1));
    await stands('ready');
    expect(line()).toBeNull();
    expect(seated()).toHaveTextContent('Run the checks.');
    send('And now?');
    await waitFor(() => expect(claude.asked).toEqual(['Run the checks.', 'And now?']));
    expect(talk.did.opened[1]!.conversation).toMatchObject({ kind: 'goes-on', opened: talk.did.opened[0]!.id });
    expect(saidEnded(), 'the person ended it themselves').toBe(0);
  });
});

describe('a turn Claude Code begins by itself', () => {
  async function goesOn() {
    const opened = await atRest();
    await inTalk(() => { opened.talk.goOn(); opened.talk.add('report', saidOf('The checks are through.')); });
    await stands('thinking');
    return opened;
  }

  it('is work: it stays when its screen is left, and another conversation waits for its end', async () => {
    const { talk, view } = await goesOn();
    view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderBusy');
    await settled();
    expect(ends()).toBe(0);
    await inTalk(() => talk.finish());
    await waitFor(() => expect(screen.queryByTestId('talk-folder-busy')).toBeNull());
    expect(ends()).toBe(1);
  });

  it('is asked about by New chat, asks for a write, and ends by Stop', async () => {
    const opened = await goesOn();
    await newChat();
    expect(question()).toHaveTextContent('working');
    fireEvent.click(screen.getByText('stay'));
    await asks(opened);
    fireEvent.click(await screen.findByTestId('talk-permission-reject'));
    await waitFor(() => expect(opened.talk.answersTo('a')).toEqual(['refuse']));
    fireEvent.click(screen.getByTestId('talk-stop'));
    await waitFor(() => expect(opened.talk.did.stopped).toHaveLength(1));
    await inTalk(() => opened.talk.finish({ kind: 'stopped' }));
    await stands('ready');
    expect(ends()).toBe(0);
  });
});

describe('leaving a conversation for another one', () => {
  it('begins the new one at the press where nothing would end, but not at the second click on Stop', async () => {
    await atRest();
    fireEvent.click(screen.getByTestId('talk-new'), { detail: 2 });
    await settled();
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByTestId('talk-new'), { detail: 1 });
    await waitFor(() => expect(ends()).toBe(1));
    expect(question()).toBeNull();
    expect(seated()).not.toHaveTextContent('Run the checks.');
  });

  it('asks before it ends one at work, and asks in other words once that one has finished', async () => {
    const { claude } = await atWork();
    await newChat();
    expect(question()).toHaveTextContent('working');
    expect(ends()).toBe(0);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(question()).toHaveTextContent('finished'));
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByText('leaveFinished'));
    await waitFor(() => expect(ends()).toBe(1));
  });

  it('keeps the card of one that waits for an answer, for the person who stays', async () => {
    const opened = await atWork();
    await asks(opened);
    await screen.findByTestId('talk-permission-card');
    await newChat();
    expect(question()).toHaveTextContent('waiting');
    fireEvent.click(screen.getByText('stay'));
    await waitFor(() => expect(question()).toBeNull());
    expect([ends(), opened.talk.did.answers]).toEqual([0, []]);
    expect(screen.getByTestId('talk-permission-card')).toBeInTheDocument();
  });

  it.each([[SERVER, 'running', 'vite'], ['not-known', 'perhaps', 'perhaps']] as const)('asks where a command runs or may run (%s), and does not say afterwards what the person just read', async (what, says, name) => {
    await atRestBeside(what);
    await newChat();
    expect(question()).toHaveTextContent(says);
    expect(question()).toHaveTextContent(name);
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(ends()).toBe(1));
    await settled();
    expect(saidEnded()).toBe(0);
  });

  it('asks on in the words of what is left: an answer that left a command, and a command that ended', async () => {
    const { claude } = await atWork();
    await newChat();
    runs(claude, SERVER);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(question()).toHaveTextContent('running'));
    fireEvent.click(screen.getByText('stay'));
    vi.useFakeTimers();
    await newChat();
    expect(question()).toHaveTextContent('running');
    runs(claude, 'nothing');
    await lookAgain();
    expect(question()).toHaveTextContent('finished');
    expect(ends()).toBe(0);
  });

  it('for a past one asks too, and only closes the list where the person picks the one they are in', async () => {
    const opened = await atWork();
    opened.talk.keep('old', {}, { words: 'Yesterday' });
    runs(opened.claude, SERVER);
    await inTalk(() => opened.claude.finish());
    await stands('ready');
    const pick = async (name: string) => {
      const list = screen.getByTestId('talk-history');
      if (list.getAttribute('aria-expanded') !== 'true') fireEvent.click(list);
      const items = await screen.findAllByTestId('talk-history-item');
      fireEvent.click(items.find((item) => item.textContent?.includes(name))!);
      await settled();
    };
    await pick('Run the checks.');
    expect(question()).toBeNull();
    expect(screen.getByTestId('talk-history')).toHaveAttribute('aria-expanded', 'false');
    await pick('Yesterday');
    expect(question()).toHaveTextContent('running');
    expect(ends()).toBe(0);
  });
});

describe('messages that wait in the line of an agent that Atlas ends', () => {
  const box = () => within(seated()).getByRole('textbox');
  /** Two messages wait for the turn to end, and the person writes a third one. */
  async function withALine(opened?: Awaited<ReturnType<typeof atWork>>) {
    opened ??= await atWork();
    for (const text of ['Then the tests.', 'And the notes.']) {
      send(text);
      await waitFor(() => expect(opened.talk.did.sent.at(-1)?.text).toContain(text));
      await settled();
    }
    fireEvent.change(box(), { target: { value: 'Still writing' } });
    return opened;
  }
  const ALL = 'Then the tests.\n\nAnd the notes.\n\nStill writing';

  it('go back to the box as they were written, above what is written there, as a new chat begins', async () => {
    const opened = await atWork();
    opened.view.rerender(<App seat={PROJECT} chosen={{ slug: 'capabilities/refund', label: 'Refund' }} />);
    const { claude, talk } = await withALine(opened);
    expect(talk.did.sent.at(-1)!.text).toContain('capabilities/refund');
    await newChat();
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(ends()).toBe(1));
    await stands('ready');
    expect(box()).toHaveValue(ALL);
    expect(claude.asksToOpen, 'the new chat sends none of them').toBe(1);
  });

  it('go back once where the terminal ends before it answers whether it took one', async () => {
    const { talk } = await atWork();
    const { promise, resolve } = Promise.withResolvers<SendBecame>();
    talk.next.send = promise;
    send('Then the tests.');
    await newChat();
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(box()).toHaveValue('Then the tests.'));
    await act(async () => resolve({ kind: 'refused', code: 'talk-send-no-agent' }));
    await stands('ready');
    expect(box()).toHaveValue('Then the tests.');
  });

  it('go back too as a past chat opens', async () => {
    const opened = await atWork();
    opened.talk.keep('old', {}, { words: 'Yesterday' });
    await inTalk(() => opened.claude.finish());
    await stands('ready');
    send('Run them again.');
    await stands('thinking');
    await withALine(opened);
    fireEvent.click(screen.getByTestId('talk-history'));
    const items = await screen.findAllByTestId('talk-history-item');
    fireEvent.click(items.find((item) => item.textContent?.includes('Yesterday'))!);
    fireEvent.click(await screen.findByText('leave'));
    await waitFor(() => expect(ends()).toBe(1));
    await stands('ready');
    expect(box()).toHaveValue(ALL);
  });

  it('go back where Stop is not heeded and the terminal ends for it', async () => {
    const { claude } = await withALine();
    claude.wire.stop = async () => ({ kind: 'done' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('talk-stop'));
    await act(() => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS));
    await settled();
    expect([ends(), (box() as HTMLTextAreaElement).value]).toEqual([1, ALL]);
  });

  it('are said not to have gone where the panel is out of sight, and stand in its box as the person returns', async () => {
    const { claude, view } = await withALine();
    claude.wire.stop = async () => ({ kind: 'done' });
    view.rerender(<App seat={LIBRARY} />);
    await screen.findByTestId('talk-folder-busy');
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('talk-folder-busy-stop'));
    await act(() => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS));
    await settled();
    // The message is drawn a task later.
    await act(() => vi.advanceTimersByTimeAsync(1));
    vi.useRealTimers();
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
    expect(screen.getByText('Then the tests.')).toBeInTheDocument();
    view.rerender(<App seat={PROJECT} />);
    await stands('ready');
    expect(box()).toHaveValue(ALL);
  });

  it('stand in the next box of the dock where the chat ends with its screen', async () => {
    const seat = 'reader:/vault:claude-acp';
    const { view } = await withALine(await atWork(<App seat={seat} kept={false} />));
    view.rerender(<App seat={seat} />);
    await stands('ready');
    await waitFor(() => expect(box()).toHaveValue('Then the tests.\n\nAnd the notes.'));
  });

  it('stay out of the box where the program died by itself, whose rows show them', async () => {
    const { claude } = await withALine();
    await inTalk(() => claude.dies());
    await stands('error');
    expect(seated()).toHaveTextContent('Then the tests.');
    expect(box()).toHaveValue('Still writing');
  });
});

describe('picking another tool', () => {
  function TwoTools() {
    const [tool, setTool] = useState('claude-acp');
    const runtimes = ['claude-acp', 'codex-acp'].map((id) => ({ id, label: id }));
    return (
      <ToastProvider>
        <AgentTalkPanelKeeper />
        <AgentTalkPanel key={tool} keepKey={`project:/vault:${tool}`} runtimeId={tool} runtimeLabel={tool} runtimes={runtimes} onRuntimeChange={setTool} vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />
      </ToastProvider>
    );
  }
  const pickCodex = async () => {
    fireEvent.click(screen.getByTestId('talk-runtime'));
    fireEvent.click((await screen.findAllByRole('option')).at(-1)!);
    await settled();
  };

  it('switches at the press where nothing would end, and asks where a command runs', async () => {
    await atRest(<TwoTools />);
    await pickCodex();
    expect(question()).toBeNull();
    await waitFor(() => expect([ends(), keys()]).toEqual([1, ['project:/vault:codex-acp']]));
    await resetPanel();
    await atRestBeside(SERVER, <TwoTools />);
    await pickCodex();
    expect([question()?.textContent?.includes('running'), ends()]).toEqual([true, 0]);
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect([ends(), keys()]).toEqual([1, ['project:/vault:codex-acp']]));
  });
});

describe('a talk that stands behind another screen and has not come up yet', () => {
  /** The map's talk keeps its seat behind the library, as the shell draws it. */
  const Shell = ({ inLibrary }: { inLibrary: boolean }) => (
    <ToastProvider>
      <AgentTalkPanelKeeper />
      <AgentTalkPanel keepKey={PROJECT} isBehind={inLibrary} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />
      {inLibrary && <AgentTalkPanel keepKey={LIBRARY} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />}
    </ToastProvider>
  );
  const libraryPanel = () => within(document.querySelector<HTMLElement>(`[data-kept-agent-panel="${LIBRARY}"]`)!);

  it.each([
    ['its terminal opens', true],
    ['it reads its conversations', false],
  ])('is ended by the Stop of the next one while %s: what it was asked is never sent', async (_when, isOpening) => {
    const claude = newClaude();
    let mayOpen = (_may: boolean) => {};
    if (isOpening) claude.hold(() => new Promise<boolean>((resolve) => { mayOpen = resolve; }));
    else claude.holdStarts();
    const view = render(<Shell inLibrary={false} />);
    if (isOpening) await stands('ready');
    else await waitFor(() => expect(claude.starts).toBe(1));
    send('Run the checks.');
    await settled();
    expect(claude.asksToOpen).toBe(isOpening ? 1 : 0);
    view.rerender(<Shell inLibrary />);
    fireEvent.click(await waitFor(() => libraryPanel().getByTestId('talk-folder-busy-stop')));
    await settled();
    await act(async () => { mayOpen(true); claude.isReady(); });
    await settled();
    expect(claude.asked).toEqual([]);
    expect(claude.talk.did.ended).toHaveLength(isOpening ? 1 : 0);
    claude.hold(async () => true);
    await waitFor(() => expect(libraryPanel().getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    fireEvent.change(libraryPanel().getByRole('textbox'), { target: { value: 'Read the notes.' } });
    fireEvent.click(libraryPanel().getByTestId('talk-send'));
    await waitFor(() => expect(claude.asked).toEqual(['Read the notes.']));
  });
});

describe('a panel that looks for its conversation of before, whose agent still runs after a reload', () => {
  const Shell = ({ inLibrary }: { inLibrary: boolean }) => (
    <ToastProvider>
      <AgentTalkPanelKeeper />
      {inLibrary
        ? <AgentTalkPanel key={LIBRARY} keepKey={LIBRARY} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />
        : <AgentTalkPanel key={PROJECT} keepKey={PROJECT} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest />}
    </ToastProvider>
  );
  const hold = () => {
    let goOn = () => {};
    const waits = new Promise<void>((resolve) => { goOn = resolve; });
    return { waits, goOn: () => goOn() };
  };

  it.each(['reads its conversations', 'takes that one up'] as const)('holds its folder while it %s, so no second agent starts there', async (moment) => {
    const claude = newClaude();
    claude.talk.keep('c-1', { stands: 'works', turns: [turnOf('turn-1', { ended: null })] }, { terminal: 'terminal-of-before' });
    const { waits, goOn } = hold();
    const { show } = claude.wire;
    if (moment === 'reads its conversations') claude.holdStarts();
    else claude.wire.show = async (...of) => { await waits; return show(...of); };
    const view = render(<Shell inLibrary={false} />);
    await waitFor(() => expect(claude.starts).toBe(1));
    await settled();
    view.rerender(<Shell inLibrary />);
    await settled();
    expect(keptPanels.read().find(({ key }) => key === PROJECT), 'it stays until it knows').toBeDefined();
    expect(seated()).toHaveAttribute('data-talk-status', 'starting');
    expect(claude.starts, 'the next one starts nothing').toBe(1);
    await act(async () => { goOn(); claude.isReady(); });
    await settled();
    expect(claude.talk.did.opened).toEqual([]);
  });

  it('holds nothing where no agent of before runs', async () => {
    const claude = newClaude();
    claude.talk.keep('c-1', { stands: 'ended' });
    const { waits, goOn } = hold();
    const { show } = claude.wire;
    claude.wire.show = async (...of) => { await waits; return show(...of); };
    const view = render(<Shell inLibrary={false} />);
    await waitFor(() => expect(claude.starts).toBe(1));
    await settled();
    view.rerender(<Shell inLibrary />);
    await stands('ready');
    expect(keys()).toEqual([LIBRARY]);
    goOn();
  });
});

describe('a chat of before, where Atlas was quit in the middle of a turn', () => {
  const Shell = ({ isBehind }: { isBehind: boolean }) => (
    <ToastProvider>
      <AgentTalkPanelKeeper />
      <AgentTalkPanel keepKey={PROJECT} isBehind={isBehind} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest />
    </ToastProvider>
  );
  const asked = (n: number, text: string) => lineOf(`person-${n}`, { kind: 'person', text, added: null, written: 'at-the-start' }, `before-${n}`);
  const whole = ['Which rules are there?', 'There are two rules.', 'Tidy them.', 'I begin with the first.'];
  const drawn = () => seated().textContent!;

  it('shows all that was said and that the last answer was cut off, and goes on as itself, also after ten minutes away', async () => {
    const claude = newClaude();
    claude.talk.keep('c-1', {
      lines: [asked(1, whole[0]!), lineOf('w1', saidOf(whole[1]!), 'before-1'), asked(2, whole[2]!), lineOf('w2', saidOf(whole[3]!), 'before-2')],
      turns: [turnOf('before-1', { ended: { kind: 'whole' } }), turnOf('before-2', { ended: { kind: 'not-told' } })],
    });
    const view = render(<Shell isBehind={false} />);
    await waitFor(() => expect(drawn()).toContain(whole[3]));
    await stands('ready');
    for (const text of whole) expect(drawn()).toContain(text);
    expect(drawn()).toContain('notice.turnCutOff');
    expect(claude.asksToOpen, 'nothing starts by itself').toBe(0);

    fireEvent.click(within(seated()).getByTestId('talk-runtime'));
    fireEvent.click(await screen.findByRole('option', { name: 'Opus' }));
    await settled();
    send('Go on.');
    await waitFor(() => expect(claude.asked).toEqual(['Go on.']));
    const goesOn = { conversation: { kind: 'goes-on', opened: 'c-1' }, model: 'opus' };
    expect(claude.talk.did.opened).toMatchObject([goesOn]);
    await inTalk(() => claude.finish());
    await stands('ready');

    vi.useFakeTimers();
    view.rerender(<Shell isBehind />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES - 1000));
    expect(ends()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await settled();
    expect(ends()).toBe(1);
    vi.useRealTimers();
    view.rerender(<Shell isBehind={false} />);
    await stands('ready');
    for (const text of [...whole, 'Go on.']) expect(drawn()).toContain(text);
    send('And the second.');
    await waitFor(() => expect(claude.asked).toEqual(['Go on.', 'And the second.']));
    expect(claude.talk.did.opened).toMatchObject([goesOn, goesOn]);
  });
});
