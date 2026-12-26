/** A conversation over the talk whose screen is left: what stays, what ends, what waits for its folder, and what the person is asked first. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, talkNow, waitFor } from '@/tests/helpers/panel-over-talk';
import { did, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { TURN_STOP_GRACE_MS } from '@/features/acp-session/model/talk/use-talk-session';
import { ToastProvider } from '@/shared/ui';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const PROJECT = 'project:/vault:claude-acp';
const LIBRARY = 'library:/vault:claude-acp';
const TEN_MINUTES = 10 * 60_000;

function App({ seat, vaultRoot = '/vault' }: { seat: string | null; vaultRoot?: string }) {
  return (
    <ToastProvider>
      <AcpChatPanelKeeper />
      {seat && <AcpChatPanel key={seat} keepKey={seat} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={vaultRoot} mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />}
    </ToastProvider>
  );
}

/** Lets every promise and effect a change set off run out, where the claim is that nothing happens. */
const settled = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const seated = () => screen.getAllByTestId('acp-chat-panel').find((each) => !each.closest('[data-kept-agent-parking]'))!;
const stands = (status: string) => waitFor(() => expect(seated()).toHaveAttribute('data-acp-status', status));
const send = (text: string) => {
  fireEvent.change(within(seated()).getByRole('textbox'), { target: { value: text } });
  fireEvent.click(within(seated()).getByTestId('acp-chat-send'));
};
const keys = () => keptPanels.read().map(({ key }) => key);
const ends = () => talkNow.claude!.talk.did.ended.length;
const saidPerhaps = () => screen.queryAllByText('leaving.endedPerhaps').length;
const question = () => screen.queryByTestId('acp-leave-question');
const newChat = async () => {
  fireEvent.click(within(seated()).getByTestId('acp-chat-new'));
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
/** Claude Code leaves a command behind, of which Atlas cannot tell how long it runs. */
async function leavesCommand({ talk }: Awaited<ReturnType<typeof atRest>>) {
  talk.next.step.set('dev', { given: { kind: 'command', command: 'pnpm dev', description: null, inBackground: true, limitMs: null, others: [] }, returned: null });
  await inTalk(() => talk.add('dev', did({ tool: 'Bash', does: 'run', command: 'pnpm dev' })));
  await settled();
}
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
    expect([ends(), keys(), saidPerhaps()]).toEqual([1, [], 0]);
  });

  it('that left a command stays for ten minutes, is there again before that, and then says once what may have ended', async () => {
    const opened = await atRest();
    await leavesCommand(opened);
    vi.useFakeTimers();
    opened.view.rerender(<App seat={null} />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES - 1_000));
    opened.view.rerender(<App seat={PROJECT} />);
    await settled();
    expect(seated()).toHaveTextContent('Run the checks.');
    opened.view.rerender(<App seat={null} />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES - 1_000));
    expect(ends()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await settled();
    expect(ends()).toBe(1);
    vi.useRealTimers();
    await waitFor(() => expect(saidPerhaps()).toBe(1));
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
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
    send('Which pages are stale?');
    expect(await screen.findByTestId('acp-starting-held')).toHaveTextContent('Which pages are stale?');
    expect(within(seated()).getByTestId('acp-turn-tail-now')).toHaveTextContent('sendWhenFree');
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
    await screen.findByTestId('acp-folder-busy');
    send('Which pages are stale?');
    fireEvent.click(await screen.findByTestId('acp-starting-take-back'));
    expect(within(seated()).getByRole('textbox')).toHaveValue('Which pages are stale?');
    expect(screen.queryByTestId('acp-starting-held')).toBeNull();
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
    expect(await within(seated()).findByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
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
    render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />);
    await stands('ready');
    send('Why is this area grey?');
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    act(() => report(true, false, false, vi.fn(), true));
    expect(screen.queryByTestId('acp-folder-busy')).toBeNull();
    await inTalk(() => claude.finish());
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderWaiting');
  });

  it('says no more than Atlas knows of a command that may run, whose Stop lets it start', async () => {
    const opened = await atRest();
    await leavesCommand(opened);
    opened.view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderPerhaps');
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    await waitFor(() => expect(screen.queryByTestId('acp-folder-busy')).toBeNull());
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
  });
});

describe('a conversation left while its card waits', () => {
  async function leftOnItsCard() {
    const opened = await atWork();
    await asks(opened);
    await screen.findByTestId('acp-permission-card');
    opened.view.rerender(<App seat={LIBRARY} />);
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderWaiting');
    return opened;
  }

  it('stays unanswered and alive, and its card is there for the person who returns', async () => {
    const { talk, view } = await leftOnItsCard();
    await settled();
    expect([talk.did.answers, ends(), keys()]).toEqual([[], 0, [PROJECT, LIBRARY]]);
    view.rerender(<App seat={PROJECT} />);
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));
    await waitFor(() => expect(talk.answersTo('a')).toEqual(['allow-once']));
  });

  it('runs its turn to the end once it is answered, and only then gives way', async () => {
    const { claude, talk } = await leftOnItsCard();
    await inTalk(() => talk.tell({ kind: 'ask-over', id: 'a' }, { kind: 'stands', stands: 'works' }));
    await waitFor(() => expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent('folderBusy'));
    await settled();
    expect(ends()).toBe(0);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(screen.queryByTestId('acp-folder-busy')).toBeNull());
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
  });

  it('is refused and ended by the Stop of the next one', async () => {
    const { talk } = await leftOnItsCard();
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    await waitFor(() => expect(screen.queryByTestId('acp-folder-busy')).toBeNull());
    expect(talk.answersTo('a')).toEqual(['refuse']);
    await waitFor(() => expect([ends(), keys()]).toEqual([1, [LIBRARY]]));
  });

  it('is ended after the grace where Claude Code does not stop', async () => {
    const { claude } = await leftOnItsCard();
    claude.wire.stop = async () => ({ kind: 'done' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    await act(() => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS - 1));
    expect(ends(), 'it has its grace').toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await settled();
    expect([ends(), keys()]).toEqual([1, [LIBRARY]]);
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
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
    await settled();
    expect(ends()).toBe(0);
    await inTalk(() => talk.finish());
    await waitFor(() => expect(screen.queryByTestId('acp-folder-busy')).toBeNull());
    expect(ends()).toBe(1);
  });

  it('is asked about by New chat, asks for a write, and ends by Stop', async () => {
    const opened = await goesOn();
    await newChat();
    expect(question()).toHaveTextContent('working');
    fireEvent.click(screen.getByText('stay'));
    await asks(opened);
    fireEvent.click(await screen.findByTestId('acp-permission-reject'));
    await waitFor(() => expect(opened.talk.answersTo('a')).toEqual(['refuse']));
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await waitFor(() => expect(opened.talk.did.stopped).toHaveLength(1));
    await inTalk(() => opened.talk.finish({ kind: 'stopped' }));
    await stands('ready');
    expect(ends()).toBe(0);
  });
});

describe('leaving a conversation for another one', () => {
  it('begins the new one at the press where nothing would end, but not at the second click on Stop', async () => {
    await atRest();
    fireEvent.click(screen.getByTestId('acp-chat-new'), { detail: 2 });
    await settled();
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByTestId('acp-chat-new'), { detail: 1 });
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
    await screen.findByTestId('acp-permission-card');
    await newChat();
    expect(question()).toHaveTextContent('waiting');
    fireEvent.click(screen.getByText('stay'));
    await waitFor(() => expect(question()).toBeNull());
    expect([ends(), opened.talk.did.answers]).toEqual([0, []]);
    expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument();
  });

  it('asks where a command may run, and does not say afterwards what the person just read', async () => {
    const opened = await atRest();
    await leavesCommand(opened);
    await newChat();
    expect(question()).toHaveTextContent('perhaps');
    expect(ends()).toBe(0);
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(ends()).toBe(1));
    await settled();
    expect(saidPerhaps()).toBe(0);
  });

  it('for a past one asks too, and only closes the list where the person picks the one they are in', async () => {
    const opened = await atWork();
    opened.talk.keep('old', {}, { words: 'Yesterday' });
    await inTalk(() => opened.claude.finish());
    await stands('ready');
    await leavesCommand(opened);
    const pick = async (name: string) => {
      const list = screen.getByTestId('acp-chat-history');
      if (list.getAttribute('aria-expanded') !== 'true') fireEvent.click(list);
      const items = await screen.findAllByTestId('acp-chat-history-item');
      fireEvent.click(items.find((item) => item.textContent?.includes(name))!);
      await settled();
    };
    await pick('Run the checks.');
    expect(question()).toBeNull();
    expect(screen.getByTestId('acp-chat-history')).toHaveAttribute('aria-expanded', 'false');
    await pick('Yesterday');
    expect(question()).toHaveTextContent('perhaps');
    expect(ends()).toBe(0);
  });
});

describe('picking another tool', () => {
  function TwoTools() {
    const [tool, setTool] = useState('claude-acp');
    const runtimes = ['claude-acp', 'codex-acp'].map((id) => ({ id, label: id }));
    return (
      <ToastProvider>
        <AcpChatPanelKeeper />
        <AcpChatPanel key={tool} keepKey={`project:/vault:${tool}`} runtimeId={tool} runtimeLabel={tool} runtimes={runtimes} onRuntimeChange={setTool} vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} />
      </ToastProvider>
    );
  }
  const pickCodex = async () => {
    fireEvent.click(screen.getByTestId('acp-chat-runtime'));
    fireEvent.click((await screen.findAllByRole('option'))[1]!);
    await settled();
  };

  it('switches at the press where nothing would end, and asks where a command may run', async () => {
    await atRest(<TwoTools />);
    await pickCodex();
    expect(question()).toBeNull();
    await waitFor(() => expect([ends(), keys()]).toEqual([1, ['project:/vault:codex-acp']]));
    await resetPanel();
    await leavesCommand(await atRest(<TwoTools />));
    await pickCodex();
    expect([question()?.textContent?.includes('perhaps'), ends()]).toEqual([true, 0]);
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect([ends(), keys()]).toEqual([1, ['project:/vault:codex-acp']]));
  });
});
