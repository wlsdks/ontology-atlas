/** Over the talk, no word of the person is lost and none goes out twice: an answer that failed, a terminal that does not open, another chat or tool picked meanwhile. */
import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { box, inTalk, newClaude, openPanel, PANEL, panel, press, resetPanel, say, stands, talkNow, transcript, userRows, waitFor, working, write, type PanelProps } from '@/tests/helpers/panel-over-talk';
import type { ClaudeInTalk } from '@/tests/helpers/claude-in-talk';
import { pickAhead } from '@/features/agent-talk';
import { createChatDraftStore } from '@/shared/lib/agent-chat/chat-drafts';
import { useIsSignInRefused } from '@/shared/lib/agent-chat/refused-sign-ins';
import { TalkUnderHead } from '@/shared/ui/agent-dock/talk-head';
import { did, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { keptPanels } from '../model/kept-panels';
import { nextRequestNonce } from '../model/request-nonce';
import { AgentTalkPanel } from './AgentTalkPanel';
import { AgentTalkPanelKeeper } from './AgentTalkPanelKeeper';
import type { OpeningRequest } from './chat-panel/chat-panel-props';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const FAILED = { kind: 'failed', by: 'server' } as const;
const WORDS = 'Stage the notes.';

afterEach(resetPanel);

async function fails(claude: ClaudeInTalk) {
  await inTalk(() => claude.finish(FAILED));
  await screen.findByTestId('talk-error');
}
async function triesAgain() {
  fireEvent.click(screen.getByTestId('talk-error-retry'));
  await stands('ready');
}
const dies = (claude: ClaudeInTalk) => inTalk(() => claude.dies());

describe('an answer that failed', () => {
  it('goes on at the next message after the folder left the list and was opened again', async () => {
    const { claude } = await working('What is a refund?');
    await inTalk(() => claude.finish({ kind: 'failed', by: 'folder-left-the-list' }));
    await waitFor(() => expect(screen.getByTestId('talk-error')).toHaveAttribute('data-trouble', 'folderLeft'));
    expect(screen.queryByTestId('talk-error-retry')).toBeNull();
    write('And a chargeback?');
    press();
    await waitFor(() => expect(claude.asked).toHaveLength(2));
    expect(claude.asked.at(-1)).toContain('And a chargeback?');
    expect(screen.queryByTestId('talk-error')).toBeNull();
  });

  it('leaves the question in the box and the thread on screen, through two failures and a retry each', async () => {
    const { claude } = await working('What is a refund?');
    await inTalk(() => { claude.talk.add('w', saidOf('Money returned to the buyer.')); claude.finish(); });
    await stands('ready');
    for (const round of [2, 3]) {
      if (box().value === '') write('And a chargeback?');
      press();
      await waitFor(() => expect(claude.asked).toHaveLength(round));
      expect(box().value).toBe('');
      await fails(claude);
      expect(box().value).toBe('And a chargeback?');
      expect(screen.getByTestId('talk-new')).toBeEnabled();
      expect(screen.getByTestId('talk-error').textContent?.includes('trouble.again')).toBe(round === 3);
      await triesAgain();
      expect(claude.asked, 'nothing goes out unasked').toHaveLength(round);
      expect(box().value).toBe('And a chargeback?');
      expect(transcript()).toContain('Money returned to the buyer.');
    }
  });

  it('takes back no question the agent had begun, nor writes over what the box holds', async () => {
    const { claude } = await working('What is a refund?');
    await inTalk(() => claude.talk.add('w', saidOf('Money returned to')));
    await fails(claude);
    expect(box().value).toBe('');
    await triesAgain();
    await say(claude, 'And a chargeback?');
    write('Later: list the fees.');
    await fails(claude);
    expect(box().value).toBe('Later: list the fees.');
  });

  it('keeps the returned question for the dock that opens next', async () => {
    const draftStore = createChatDraftStore(null);
    const { claude } = await working('What is a refund?', { draftStore });
    await fails(claude);
    cleanup();
    await openPanel({ draftStore });
    expect(box().value).toBe('What is a refund?');
  });

  it('returns a folded app block folded', async () => {
    const { claude, shows } = await openPanel();
    shows({ openingRequest: { text: 'Check this concept.\n\nScope:\n- capabilities/refund', nonce: 5 } });
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await fails(claude);
    expect(box().value).toBe('Check this concept.');
    fireEvent.click(screen.getByTestId('talk-seated-detail'));
    expect(screen.getByTestId('talk-seated-detail-text')).toHaveTextContent('capabilities/refund');
  });

  it.each([
    ['a line of its own', { openingRequest: { text: 'Map the rest.', shown: 'Mapping, part 1', nonce: 6 } }],
    ['a fix', { fixId: 'atlas/fix-1', openingRequest: { text: 'Fix this workaround.', nonce: 7 } }],
    ['an investigation', { openingRequest: { text: 'Investigate this gap.', nonce: 8, investigation: { runtimeId: 'claude-acp', revalidate: async () => true } } }],
  ])('never puts a request the app wrote in the box: %s', async (_, props) => {
    const { openingRequest, ...always } = props as Partial<PanelProps>;
    const { claude, shows } = await openPanel(always);
    shows({ ...always, openingRequest });
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await fails(claude);
    expect(box().value).toBe('');
  });

  it('draws one card where the program ends, and says that what it did is kept only where it had begun', async () => {
    const { claude } = await working('What is a refund?');
    await dies(claude);
    const card = await screen.findByTestId('talk-error');
    expect(card).toHaveAttribute('data-trouble', 'exited');
    expect(card).not.toHaveTextContent('trouble.exited.kept');
    expect(document.querySelector('[data-talk-entry="notice"]')).toBeNull();
    expect(box().value).toBe('What is a refund?');
    await triesAgain();
    press();
    await waitFor(() => expect(claude.asked).toHaveLength(2));
    await inTalk(() => claude.talk.add('w', saidOf('Money returned to')));
    await dies(claude);
    await waitFor(() => expect(screen.getByTestId('talk-error')).toHaveTextContent('trouble.exited.kept trouble.again'));
    expect(box().value).toBe('');
  });

  it('leads to the terminal where Claude Code is signed out, which is where a person signs in', async () => {
    const { claude } = await working('What is a refund?');
    await inTalk(() => claude.finish({ kind: 'failed', by: 'sign-in' }));
    const card = await screen.findByTestId('talk-error');
    expect(card).toHaveAttribute('data-trouble', 'auth');
    expect(screen.queryByTestId('connect-in-agents')).toBeNull();
    fireEvent.click([...card.querySelectorAll('button')].find((button) => button.textContent?.includes('openTerminal'))!);
    expect(await screen.findByTestId('talk-terminal')).toBeInTheDocument();
  });

  it('tells Agents that the sign-in was refused, until an answer shows that it holds', async () => {
    const isRefused = renderHook(() => useIsSignInRefused('codex-acp')).result;
    const { claude: codex } = await working('What is a refund?', { runtimeId: 'codex-acp', runtimeLabel: 'Codex' });
    await inTalk(() => codex.finish({ kind: 'failed', by: 'sign-in' }));
    await waitFor(() => expect(isRefused.current).toBe(true));
    await triesAgain();
    await say(codex, 'And now?');
    expect(isRefused.current, 'a message alone shows nothing').toBe(true);
    await inTalk(() => { codex.talk.add('a', saidOf('Money returned.')); codex.finish(); });
    await waitFor(() => expect(isRefused.current).toBe(false));
  });
});

it('says before the first message whose sign-in and settings the chat runs on', async () => {
  await openPanel();
  expect(screen.getByTestId('agent-connection-note')).toHaveTextContent('connection.note:{"program":"Claude Code"}');
});

describe('under a head', () => {
  const underHead = (props: Partial<ComponentProps<typeof AgentTalkPanel>> = {}) => (
    <TalkUnderHead title="Folder chat" name="Moru" closeLabel="Close" closeTestId="close" onClose={() => {}}>
      <AgentTalkPanel key={props.keepKey} {...PANEL} {...props} />
    </TalkUnderHead>
  );
  const PROMISE = 'folderTalk.sentence:{"agent":"Claude Code"}';

  it('puts what acts on the conversation in it, and who answers beside Send, which says where what is sent goes', async () => {
    newClaude();
    render(underHead());
    const menu = await within(screen.getByTestId('talk-footer')).findByTestId('talk-runtime');
    expect(within(screen.getByTestId('talk-head')).getByTestId('talk-new')).toBeInTheDocument();
    expect(screen.getAllByTestId('talk-new')).toHaveLength(1);
    expect(screen.getAllByTestId('talk-runtime')).toHaveLength(1);
    expect(menu).toHaveAccessibleDescription(PROMISE);
    expect(screen.getByTestId('talk-sentence')).toHaveTextContent(PROMISE);
  });

  it('only names the program of a fix, which cannot be changed', async () => {
    newClaude();
    render(underHead({ fixId: 'fix-1' }));
    await screen.findByTestId('agent-talk-panel');
    expect(screen.queryByTestId('talk-runtime')).not.toBeInTheDocument();
    expect(screen.getByTestId('talk-runtime-label')).toHaveTextContent('Claude Code');
    expect(screen.queryByTestId('agent-connection-identity')).not.toBeInTheDocument();
  });

  it('takes out what acts on a talk that goes on out of sight', async () => {
    const claude = newClaude();
    const of = (keepKey: string) => <><AgentTalkPanelKeeper />{underHead({ keepKey })}</>;
    const { rerender } = render(of('library:/vault:claude-acp'));
    await stands('ready');
    await say(claude, WORDS);
    rerender(of('project:/vault:claude-acp'));
    await waitFor(() => expect(screen.getAllByTestId('agent-talk-panel')).toHaveLength(2));
    expect(within(screen.getByTestId('talk-head')).getAllByTestId('talk-new')).toHaveLength(1);
  });
});

it('shows a command that was refused as declined, and one that failed as failed', async () => {
  const { claude } = await working('Run both.');
  await inTalk(() => { claude.talk.add('a', did({ command: 'a' }, 'refused')); claude.talk.add('b', did({ command: 'b' }, 'failed')); });
  await waitFor(() => expect([...document.querySelectorAll<HTMLElement>('[data-tool-outcome]')].map((row) => row.dataset.toolOutcome)).toEqual(['declined', 'failed']));
});

describe.each([['that ends with its screen', undefined], ['that is kept', 'library:/vault:claude-acp']])('a message whose terminal has yet to open, in a panel %s', (_, keepKey) => {
  /** `lets(false)` has the terminal refused. */
  async function opening() {
    const claude = newClaude();
    let lets = (_mayStart: boolean) => {};
    claude.hold(() => new Promise((resolve) => { lets = resolve; }));
    claude.talk.keep('past', {}, { words: 'Chat past' });
    const view = render(<><AgentTalkPanelKeeper /><AgentTalkPanel {...PANEL} keepKey={keepKey} /></>);
    await stands('ready');
    press(WORDS);
    await waitFor(() => expect(claude.asksToOpen).toBe(1));
    return { claude, view, lets: (mayStart: boolean) => act(async () => lets(mayStart)) };
  }

  it('stands in the thread and goes out once', async () => {
    const { claude, lets } = await opening();
    await waitFor(() => expect(transcript()).toContain(WORDS));
    await lets(true);
    await waitFor(() => expect(claude.asked).toEqual([WORDS]));
    expect(userRows()).toHaveLength(1);
    expect(box().value).toBe('');
    await inTalk(() => claude.finish());
    await stands('ready');
    expect(claude.asked).toEqual([WORDS]);
  });

  it('returns to the box where the terminal does not open', async () => {
    const { claude, lets } = await opening();
    await lets(false);
    await screen.findByTestId('talk-error');
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(userRows()).toEqual([]);
    expect(claude.asksToOpen).toBe(1);
  });

  it('returns to the box, and goes into no other chat, where the person opens one meanwhile', async () => {
    const { claude, lets } = await opening();
    fireEvent.click(await screen.findByTestId('talk-history'));
    const row = await screen.findByTestId('talk-history-item');
    fireEvent.click(row.querySelector('button') ?? row);
    fireEvent.click(await screen.findByRole('button', { name: 'leave' }));
    await waitFor(() => expect(box().value).toBe(WORDS));
    await lets(true);
    await stands('ready');
    expect(userRows()).toEqual([]);
    await waitFor(() => expect(claude.talk.did.ended).toHaveLength(1));
    expect(claude.asked).toEqual([]);
    expect(box().value).toBe(WORDS);
  });
});

it.each([['another tool', { runtimeId: 'codex-acp' }], ['another folder', { vaultRoot: '/other' }]])('a message whose terminal has yet to open returns to the box when the panel shows %s', async (_, other) => {
  const claude = newClaude();
  let lets = () => {};
  claude.hold(() => new Promise((resolve) => { lets = () => resolve(true); }));
  const { shows } = await openPanel({}, claude);
  press(WORDS);
  await waitFor(() => expect(claude.asksToOpen).toBe(1));
  shows(other);
  await waitFor(() => expect(box().value).toBe(WORDS));
  await act(async () => lets());
  await stands('ready');
  await waitFor(() => expect(claude.talk.did.ended).toHaveLength(1));
  expect(userRows()).toEqual([]);
  expect(claude.asked).toEqual([]);
});

it('a message that comes back while its screen is closed is in the box when the screen opens again', async () => {
  const claude = newClaude();
  let refuse = () => {};
  claude.hold(() => new Promise((resolve) => { refuse = () => resolve(false); }));
  const screenOf = (isOpen: boolean) => <><AgentTalkPanelKeeper />{isOpen ? <AgentTalkPanel {...PANEL} keepKey="library:/vault:claude-acp" /> : null}</>;
  const { rerender } = render(screenOf(true));
  await stands('ready');
  press(WORDS);
  await waitFor(() => expect(claude.asksToOpen).toBe(1));
  rerender(screenOf(false));
  await act(async () => refuse());
  rerender(screenOf(true));
  await waitFor(() => expect(box().value).toBe(WORDS));
  expect(claude.asked).toEqual([]);
});

it('a message that returns while another chat of the dock has the box is there once the box is back', async () => {
  const claude = newClaude();
  let refuse = () => {};
  claude.hold(() => new Promise((resolve) => { refuse = () => resolve(false); }));
  const of = (isBoxElsewhere: boolean) => <><AgentTalkPanelKeeper /><AgentTalkPanel {...PANEL} keepKey="library:/vault:claude-acp" isBoxElsewhere={isBoxElsewhere} /></>;
  const { rerender } = render(of(false));
  await stands('ready');
  press(WORDS);
  await waitFor(() => expect(claude.asksToOpen).toBe(1));
  rerender(of(true));
  await act(async () => refuse());
  await stands('error');
  rerender(of(false));
  await waitFor(() => expect(box().value).toBe(WORDS));
});

describe('a request pressed on a screen goes out once, whichever tool the person picks next', () => {
  const app = (tool: string | null, openingRequest: OpeningRequest, onUnsent?: () => void, parksTurns?: 'chosen') => (
    <>
      <AgentTalkPanelKeeper />
      {tool ? <AgentTalkPanel {...PANEL} key={tool} keepKey={`project:/vault:${tool}`} runtimeId={tool} openingRequest={openingRequest} onOpeningRequestUnsent={onUnsent} parksTurns={parksTurns} /> : null}
    </>
  );
  const pressed = () => ({ text: 'Write the wiki pages.', nonce: nextRequestNonce() });
  const picks = (tool: string) => act(() => keptPanels.toolPicker('project:/vault:claude-acp')(tool));

  it('is not sent again once it was answered', async () => {
    const [claude, request] = [newClaude(), pressed()];
    const view = render(app('claude-acp', request));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await inTalk(() => claude.finish());
    await stands('ready');
    view.rerender(app(null, request));
    view.rerender(app('codex-acp', request));
    await stands('ready');
    expect(claude.asked).toHaveLength(1);
  });

  it('stays with the first tool where its turn goes on, and the picked one says whom it waits for', async () => {
    const [claude, request] = [newClaude(), pressed()];
    const view = render(app('claude-acp', request));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await stands('thinking');
    picks('codex-acp');
    view.rerender(app('codex-acp', request));
    const picked = within(document.querySelector<HTMLElement>('[data-kept-agent-panel="project:/vault:codex-acp"]')!);
    await waitFor(() => expect(picked.getByTestId('talk-folder-busy')).toHaveTextContent('Claude Code'));
    expect([claude.asked.length, claude.talk.did.ended]).toEqual([1, []]);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(picked.queryByTestId('talk-folder-busy')).toBeNull());
    expect(claude.asked).toHaveLength(1);
  });

  it('is sent to the tool picked where the first one ends with its screen', async () => {
    const [claude, request] = [newClaude(), pressed()];
    const view = render(app('claude-acp', request, undefined, 'chosen'));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await stands('thinking');
    picks('codex-acp');
    view.rerender(app('codex-acp', request, undefined, 'chosen'));
    await waitFor(() => expect(claude.asked).toHaveLength(2));
    expect(claude.talk.did.ended).toHaveLength(1);
  });

  it('is sent once by the tool picked before the first one heard it', async () => {
    let taken = () => {};
    talkNow.snapshot = new Promise((resolve) => { taken = () => resolve({ ready: false, reason: 'store-unavailable' }); });
    const [claude, request, unsent] = [newClaude(), pressed(), vi.fn()];
    const view = render(app('claude-acp', request, unsent, 'chosen'));
    await stands('thinking');
    picks('codex-acp');
    view.rerender(app('codex-acp', request, unsent, 'chosen'));
    await act(async () => taken());
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await stands('thinking');
    expect(claude.asked).toHaveLength(1);
    expect(unsent).not.toHaveBeenCalled();
  });

  it('is not sent again where the person stopped it, though its agent has yet to end it', async () => {
    const [claude, request] = [newClaude(), pressed()];
    const heeds = claude.wire.stop;
    claude.wire.stop = (terminal) => claude.talk.wire.stop(terminal);
    const view = render(app('claude-acp', request));
    await waitFor(() => expect(claude.asked).toHaveLength(1));
    await stands('thinking');
    fireEvent.click(screen.getByTestId('talk-stop'));
    await waitFor(() => expect(claude.talk.did.stopped).toHaveLength(1));
    claude.wire.stop = heeds;
    expect(panel()).toHaveAttribute('data-talk-status', 'thinking');
    picks('codex-acp');
    view.rerender(app('codex-acp', request));
    await stands('ready');
    expect(claude.asked).toHaveLength(1);
  });
});

describe('words given to one agent while another is picked', () => {
  const app = (tool: string) => (
    <>
      <AgentTalkPanelKeeper />
      <AgentTalkPanel {...PANEL} key={tool} keepKey={`project:/vault:${tool}`} runtimeId={tool} />
    </>
  );
  const shown = (tool: string) => within(document.querySelector<HTMLElement>(`[data-kept-agent-panel="project:/vault:${tool}"]`)!);

  it('go out with the model picked for the next one once the first has ended, and that turn ends too', async () => {
    const claude = newClaude();
    const view = render(app('codex-acp'));
    await stands('ready');
    await say(claude, 'First');
    act(() => pickAhead('/vault', 'claude-acp', { model: 'opus' }));
    view.rerender(app('claude-acp'));
    const picked = shown('claude-acp');
    await waitFor(() => expect(picked.queryByTestId('talk-folder-busy')).not.toBeNull());
    fireEvent.change(picked.getByRole('textbox'), { target: { value: 'For Opus' } });
    fireEvent.click(picked.getByTestId('talk-send'));
    await inTalk(() => claude.finish());
    await waitFor(() => expect(claude.asked).toEqual(['First', 'For Opus']));
    expect(claude.talk.did.opened.at(-1)).toMatchObject({ program: 'claude-code', model: 'opus' });
    await inTalk(() => claude.finish());
    await waitFor(() => expect(picked.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  });

  it('are waited for by the first agent, which ends only once none is left', async () => {
    const claude = newClaude();
    const view = render(app('claude-acp'));
    await stands('ready');
    await say(claude, 'First');
    press('Second');
    await waitFor(() => expect(claude.talk.did.sent.map(({ text }) => text)).toEqual(['Second']));
    await inTalk(() => claude.talk.waits('Second'));
    view.rerender(app('codex-acp'));
    await inTalk(() => claude.talk.finish());
    await inTalk(() => claude.talk.begin('Second'));
    expect(claude.talk.did.ended).toEqual([]);
  });

  it('stay with the agent they were sent to while the person looks at the first one, and go out once that has answered', async () => {
    const claude = newClaude();
    const view = render(app('claude-acp'));
    await stands('ready');
    await say(claude, 'First');
    act(() => keptPanels.toolPicker('project:/vault:claude-acp')('codex-acp'));
    view.rerender(app('codex-acp'));
    const codex = shown('codex-acp');
    await waitFor(() => expect(codex.queryByTestId('talk-folder-busy')).not.toBeNull());
    fireEvent.change(codex.getByRole('textbox'), { target: { value: 'For Codex' } });
    fireEvent.click(codex.getByTestId('talk-send'));
    act(() => keptPanels.toolPicker('project:/vault:codex-acp')('claude-acp'));
    view.rerender(app('claude-acp'));
    await waitFor(() => expect(shown('claude-acp').getByRole('textbox')).toHaveValue(''));
    expect(claude.asked).toEqual(['First']);
    expect(shown('claude-acp').getByTestId('talk-awaited')).toHaveTextContent('awaitedBy');
    await inTalk(() => claude.finish());
    await waitFor(() => expect(claude.asked).toEqual(['First', 'For Codex']));
    expect(shown('claude-acp').queryByTestId('talk-awaited')).toBeNull();
    expect(claude.talk.did.opened.at(-1)).toMatchObject({ program: 'codex' });
    expect(shown('claude-acp').getByRole('textbox')).toHaveValue('');
    view.rerender(app('codex-acp'));
    await inTalk(() => claude.finish());
    expect(await codex.findByText('For Codex')).toBeInTheDocument();
  });
});
