import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bootSession, bridge, emit, permissionRequest, replyTo, resetPanelHarness, sendTurn, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';
import { did, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import type { Became } from '@/shared/lib/atlas-client/act';
import type { Acts } from '@/shared/lib/atlas-client/call';
import { invokeOf, type ActFakes } from '@/tests/helpers/fake-operations';
import { talkBoxes } from '@/features/talk-box';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { SECOND_TAP_MS } from '@/shared/lib/keyboard/stray-key';

import { panelBoxOf } from '../model/use-panel-talk';
import { AcpChatPanel } from './AcpChatPanel';

import en from '../../../../messages/en/acpChat.json';
import ja from '../../../../messages/ja/acpChat.json';
import ko from '../../../../messages/ko/acpChat.json';
import zh from '../../../../messages/zh/acpChat.json';

/** The panel over the person's own Claude Code in a terminal, as it stands once the switch is on. */

const CHOICE = { kind: 'choice', questions: [{ text: 'Which one?', takesSeveral: false, options: [{ label: 'Left', description: '' }, { label: 'Right', description: '' }] }] } as never;

const at = vi.hoisted(() => ({ isInTerminal: true, talk: null as StandinTalk | null, asked: null as Acts['talk_send']['input'] | null, stopped: '' }));

vi.mock('../model/panel-engine', async (original) => {
  const { panelEngineOf, panelNameOf } = await original<typeof import('../model/panel-engine')>();
  const engineOf = (runtimeId: string) => panelEngineOf(runtimeId, at.isInTerminal);
  return { panelEngineOf: engineOf, panelNameOf: (runtimeId: string, label: string) => panelNameOf(runtimeId, label, engineOf(runtimeId)) };
});
vi.mock('@/features/acp-session/model/talk/page-talk-wire', () => ({
  pageTalkWire: new Proxy({}, { get: (_, act: keyof StandinTalk['wire']) => (...given: never[]) => (at.talk!.wire[act] as (...all: never[]) => unknown)(...given), ownKeys: () => ['open', 'read', 'send', 'stop', 'answer', 'step', 'hold', 'end', 'list', 'show', 'before'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }),
}));
vi.mock('@tauri-apps/api/core', async (original) => {
  const core = await original<typeof import('@tauri-apps/api/core')>();
  class Channel {
    onmessage: unknown;
    constructor(onmessage: unknown) {
      this.onmessage = onmessage;
    }
  }
  return { ...core, Channel, invoke: (name: string, input?: unknown) => invokeOf(talkActs(), (other, given) => core.invoke(other, given as never))(name, input) };
});

const refusal = <Code extends string>(code: Code) => ({ code, class: 'changed', retry: { kind: 'never' } }) as const;

/** What the box writes and stops reaches the stand-in as Rust would take it. */
function talkActs(): ActFakes {
  return {
    talk_send: {
      offer: (input) => { at.asked = input; return { shown: null }; },
      press: async (): Promise<Became<'talk_send'>[]> => {
        const became = await at.talk!.wire.send({ ...at.asked!, says: null });
        if (became.kind === 'refused') return [{ kind: 'not-done', failure: refusal(became.code as Acts['talk_send']['code']) }];
        return [became.kind === 'unknown' ? became : { kind: 'done', did: became }];
      },
    },
    talk_stop: {
      offer: ({ terminal }) => { at.stopped = terminal; return { shown: null }; },
      press: async (): Promise<Became<'talk_stop'>[]> => {
        const became = await at.talk!.wire.stop(at.stopped);
        if (became.kind === 'refused') return [{ kind: 'not-done', failure: refusal(became.code as Acts['talk_stop']['code']) }];
        return [became.kind === 'unknown' ? became : { kind: 'done', did: null }];
      },
    },
  };
}
vi.mock('@/features/terminal', () => ({
  openTerminal: () => ({ focus: () => {}, close: () => {} }),
  TerminalPane: ({ name }: { name: string }) => <div data-testid="standin-terminal">{name}</div>,
}));

afterEach(async () => {
  await resetPanelHarness();
  writeAskBeforeEveryWrite(false);
  at.isInTerminal = true;
});

const box = () => screen.getByRole('textbox', { name: 'composerLabel' }) as HTMLTextAreaElement;
const say = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
};

async function openTalkPanel(props: Partial<ComponentProps<typeof AcpChatPanel>> = {}, talk = standinTalk()) {
  at.talk = talk;
  render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} {...props} />);
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  return talk;
}

async function working(text = 'Tidy the notes.') {
  const talk = await openTalkPanel();
  say(text);
  await waitFor(() => expect(talk.did.opened).toHaveLength(1));
  await act(async () => talk.begin(text));
  return talk;
}

/** What is drawn, without the marks that name one row or one minute. */
function drawn(): string {
  const panel = screen.getByTestId('acp-chat-panel').cloneNode(true) as HTMLElement;
  panel.querySelectorAll('[data-testid="acp-turn-elapsed"], [data-testid="acp-turn-took"], [data-testid="acp-chat-model"], [data-testid="acp-chat-mode"]').forEach((time) => time.remove());
  return panel.outerHTML.replace(/ (?:id|for|name|aria-[a-z]+|data-[a-z-]*id|style)="[^"]*"/g, '').replace(/connection\.note[^<]*/, 'connection.note').replaceAll('><', '>\n<');
}

describe('a panel over Claude Code in a terminal', () => {
  it('draws the same conversation as the panel over the adapter does', async () => {
    const seen: string[][] = [];
    for (const isInTerminal of [false, true]) {
      at.isInTerminal = isInTerminal;
      const steps: string[] = [];
      let talk: StandinTalk | null = null;
      if (isInTerminal) talk = await working();
      else {
        await bootSession({}, { currentModeId: 'default', availableModes: [{ id: 'default', name: 'default' }, { id: 'plan', name: 'plan' }] });
        await sendTurn('Tidy the notes.');
      }
      steps.push(drawn());
      const file = { toolCallId: 'r1', title: 'Read /vault/docs/a.md', kind: 'read', rawInput: { file_path: '/vault/docs/a.md' } };
      await act(async () => {
        if (talk) talk.add('r1', did({ tool: 'Read', does: 'read', files: ['/vault/docs/a.md'] }));
        else emit({ method: 'session/update', params: { update: { sessionUpdate: 'tool_call', ...file, status: 'completed' } } });
      });
      steps.push(drawn());
      await act(async () => {
        if (talk) talk.ask('77', { kind: 'write', file: '/elsewhere/b.md', text: '', others: [] }, { step: 'tc1' });
        else emit(permissionRequest('/elsewhere/b.md'));
      });
      await screen.findByTestId('acp-permission-card');
      fireEvent.click(screen.getByTestId('acp-permission-reject'));
      await waitFor(() => expect(screen.queryByTestId('acp-permission-card')).toBeNull());
      if (talk) await act(async () => talk!.tell({ kind: 'ask-over', id: '77' }, { kind: 'stands', stands: 'works' }));
      await act(async () => {
        if (talk) {
          talk.add('w1', saidOf('Both notes are tidy.'));
          talk.finish();
        } else {
          emit({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Both notes are tidy.' } } } });
          replyTo('session/prompt', { stopReason: 'end_turn' });
        }
      });
      await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
      await waitFor(() => expect(screen.getByText('Both notes are tidy.')).toBeInTheDocument());
      if (!talk) {
        await waitFor(() => expect(bridge.sent.some(({ method }) => method === 'session/list')).toBe(true));
        await act(async () => replyTo('session/list', { sessions: [{ sessionId: 's-1', cwd: '/vault', title: 'Tidy the notes.', updatedAt: null }] }));
      }
      steps.push(drawn());
      seen.push(steps);
      await resetPanelHarness();
    }
    seen[0]!.forEach((step, index) => expect(seen[1]![index]).toBe(step));
  });

  const CHANGES_NOTHING = [[en, /changes nothing/], [ko, /아무것도 바꾸지 않아요/], [ja, /何も変更しません/], [zh, /不做任何修改/]] as const;
  type Suggestion = keyof typeof en.suggest;
  const offered = (Object.keys(en.suggest) as Suggestion[]).filter((kind) => typeof en.suggest[kind] === 'object' && 'because' in (en.suggest[kind] as object));
  it.each(offered)('lets the request of a row that promises to change nothing only read: %s', async (kind) => {
    const promises = CHANGES_NOTHING.map(([words, promise]) => promise.test((words.suggest[kind] as { because: string }).because));
    expect(new Set(promises).size, 'every language promises the same').toBe(1);
    const talk = await openTalkPanel({ suggestions: [{ kind: kind as never, params: { count: 2, slug: 'capabilities/billing', subject: 'Billing' } }] });
    fireEvent.click(screen.getByTestId(`acp-chat-suggestion-${kind}`));
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]?.limit).toBe(promises[0] ? 'reads-only' : 'follows');
  });

  it('keeps the words in the box when it did not open, and says why', async () => {
    const talk = await openTalkPanel();
    talk.next.open = { kind: 'refused', why: 'talk-open-no-room' };
    say('Tidy the notes.');
    await screen.findByTestId('acp-chat-error');
    expect(screen.getByTestId('acp-chat-error')).toHaveAttribute('data-trouble', 'talkOpen');
    expect(box().value).toBe('Tidy the notes.');
    expect(box()).toBeEnabled();
    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await waitFor(() => expect(screen.getByTestId('acp-chat-send')).toBeEnabled());
    expect(talk.did.opened, 'nothing goes out again unasked').toHaveLength(1);
  });

  it('offers a new conversation where this one cannot go on, and begins none by itself', async () => {
    const talk = await working();
    await act(async () => talk.finish());
    await act(async () => talk.tell({ kind: 'stands', stands: 'ended' }));
    talk.next.open = { kind: 'refused', why: 'talk-open-cannot-go-on' };
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    say('And the rest.');
    await waitFor(() => expect(screen.getByTestId('acp-chat-error')).toHaveAttribute('data-trouble', 'talkGone'));
    expect(screen.queryByTestId('acp-chat-error-retry')).toBeNull();
    expect(box().value).toBe('And the rest.');
    fireEvent.click(screen.getByTestId('acp-chat-error-new'));
    await waitFor(() => expect(screen.queryByTestId('acp-chat-error')).toBeNull());
    expect(box().value).toBe('And the rest.');
    expect(talk.did.opened).toHaveLength(2);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(talk.did.opened.at(-1)?.conversation).toEqual({ kind: 'new' }));
  });

  it('asks before it goes on with one that is open in another terminal, and goes on here on that word', async () => {
    const talk = standinTalk();
    talk.keep('c-1', {}, { words: 'Tidy the notes' });
    await openTalkPanel({ resumeLatest: true }, talk);
    talk.next.open = { kind: 'refused', why: 'talk-open-runs-elsewhere' };
    say('And the rest.');
    expect(await screen.findByTestId('acp-chat-error')).toHaveAttribute('data-trouble', 'talkElsewhere');
    expect(screen.queryByTestId('acp-chat-error-retry')).toBeNull();
    expect(box().value).toBe('And the rest.');
    fireEvent.click(screen.getByTestId('acp-chat-error-here-too'));
    await waitFor(() => expect(screen.queryByTestId('acp-chat-error')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('acp-chat-send')).toBeEnabled());
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(talk.did.opened.at(-1)?.conversation).toMatchObject({ kind: 'goes-on', opened: 'c-1', alsoElsewhere: true }));
  });

  it('opens the first conversation again from the list after a clear in its terminal', async () => {
    const talk = await working();
    const first = talk.did.opened[0]!.id;
    talk.relist(first, { terminal: null });
    talk.keep('c-2', {}, { terminal: 'terminal-1', words: 'After the clear' });
    await act(async () => talk.finish());
    fireEvent.click(await screen.findByTitle('history'));
    const row = (await screen.findAllByTestId('acp-chat-history-item')).find(({ textContent }) => textContent?.includes('Tidy the notes.'));
    fireEvent.click(row!);
    await waitFor(() => expect(talk.did.shown).toEqual([first]));
  });

  it('says in the list which past chat Claude Code has no more, and offers a new one once it is opened', async () => {
    const talk = standinTalk();
    talk.keep('c-1', { hasUnheardPast: true }, { words: 'Tidy the notes', goesOn: 'gone' });
    talk.keep('c-2', {}, { words: 'Name the domains' });
    await openTalkPanel({}, talk);
    fireEvent.click(screen.getByTitle('history'));
    const rows = await screen.findAllByTestId('acp-chat-history-item');
    expect(rows.map((row) => row.textContent?.includes('historyCannotGoOn.gone'))).toEqual([true, false]);
    fireEvent.click(rows[0]!);
    const card = await screen.findByTestId('acp-chat-error');
    expect(card).toHaveAttribute('data-trouble', 'talkGone');
    expect(talk.did.opened).toEqual([]);
  });

  it('queues a second message while a turn runs, and gives it back when it is refused', async () => {
    const talk = await working();
    say('And the rest.');
    await waitFor(() => expect(talk.did.sent.map(({ text }) => text)).toEqual(['And the rest.']));
    expect(await screen.findByTestId('talk-queued')).toBeInTheDocument();
    expect(box().value).toBe('');
    await act(async () => talkBoxes.forget(panelBoxOf('terminal-1')));
    talk.next.send = { kind: 'refused', code: 'talk-send-menu-stands' };
    say('One more.');
    await waitFor(() => expect(box().value).toBe('One more.'));
    expect(screen.getByTestId('acp-chat-talk-notice')).toHaveTextContent('openTerminal');
  });

  it('draws a message once, also after its turn', async () => {
    const talk = await working();
    await act(async () => talk.finish());
    await waitFor(() => expect(screen.getByTestId('acp-chat-send')).toBeInTheDocument());
    say('And the rest.');
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    expect(screen.queryByTestId('talk-under-way')).toBeNull();
    await act(async () => talk.begin('And the rest.'));
    await act(async () => talk.finish());
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(screen.queryByTestId('talk-under-way')).toBeNull();
    expect(screen.getAllByText('And the rest.')).toHaveLength(1);
  });

  it('answers a choice with what the person picked, and never before every question has an answer', async () => {
    const talk = await working();
    await act(async () => talk.ask('q', CHOICE));
    await screen.findByTestId('acp-choice-card');
    expect(screen.queryByTestId('acp-permission-allow')).toBeNull();
    expect(screen.getByTestId('acp-choice-send')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Right' }));
    fireEvent.click(screen.getByTestId('acp-choice-send'));
    await waitFor(() => expect(box()).toHaveFocus());
    await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'q', answer: { kind: 'choose', picked: [['Right']] } }]));
  });

  it('offers what Claude Code offers beside yes and no, and says a write outside the place of its screen', async () => {
    const talk = standinTalk();
    at.talk = talk;
    render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} isOutsidePlace={() => true} judgeWrite={() => ({ state: 'checking' })} />);
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    say('Run it');
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    await act(async () => talk.begin('Run it'));
    await act(async () => talk.ask('a1', { kind: 'command', command: 'npm test', description: null, inBackground: false, limitMs: null, others: [] }, { offers: [{ kind: 'rules', rules: ['Bash(npm test *)'], lasts: 'for-the-person-here' }] }));
    const offer = await screen.findByTestId('acp-permission-offer');
    expect(offer).toHaveTextContent('rules');
    expect(screen.getByTestId('acp-permission-outside-place')).toBeInTheDocument();
    expect(screen.getByTestId('acp-permission-allow'), 'no check of the page holds the answer').toBeEnabled();
    fireEvent.click(offer);
    await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'a1', answer: { kind: 'allow-as-offered', offer: 0 } }]));
  });

  it('takes a plan by its own words, and says on Enter that the question comes first', async () => {
    const talk = await working();
    await act(async () => talk.ask('p', { kind: 'plan', plan: 'Read, then write.' }));
    expect(await screen.findByTestId('acp-permission-allow')).toHaveTextContent('plan.go');
    expect(screen.getByText('Read, then write.')).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: 'Wait.' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(await screen.findByTestId('acp-chat-talk-notice')).toBeInTheDocument();
    expect(talk.did.sent).toEqual([]);
    expect(box().value).toBe('Wait.');
    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(talk.answersTo('p')).toEqual(['refuse']));
  });

  it.each([['a permission', { kind: 'plan', plan: 'Read, then write.' }, 'acp-permission-reject'], ['a choice', CHOICE, 'acp-choice-skip']] as const)('sends no words by the second Enter of an answer to %s', async (_, what, press) => {
    const talk = await working();
    await act(async () => talk.ask('p', what));
    fireEvent.change(box(), { target: { value: 'Wait.' } });
    fireEvent.click(await screen.findByTestId(press));
    fireEvent.keyDown(box(), { key: 'Enter' });
    fireEvent.keyDown(box(), { key: 'Enter', repeat: true });
    expect(talk.did.sent).toEqual([]);
    expect(box().value).toBe('Wait.');
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + SECOND_TAP_MS);
    fireEvent.keyDown(box(), { key: 'Enter' });
    clock.mockRestore();
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
  });

  it('shows whole what a tool is given, also where it is longer than any rule reads', async () => {
    const talk = await working();
    const text = `${'word '.repeat(60_000)}the end`;
    await act(async () => talk.ask('c', { kind: 'tool', name: 'mcp__notes__send', fields: [{ name: 'to', value: 'everyone' }, { name: 'body', value: text }] }, { tool: 'mcp__notes__send' }));
    await screen.findByTestId('acp-permission-card');
    expect(screen.getAllByTestId('acp-permission-argument').map(({ textContent }) => textContent)).toEqual(['to: everyone', `body: ${text}`]);
  });

  it('shows what a write sends beside its text', async () => {
    const talk = await working();
    await act(async () => talk.ask('c', { kind: 'write', file: '/vault/docs/a.md', text: 'x', others: [{ name: 'force', value: 'true' }] }));
    await screen.findByTestId('acp-permission-card');
    expect(screen.getAllByTestId('acp-permission-argument').map(({ textContent }) => textContent)).toEqual(['force: true']);
  });

  it('shows the terminal while only that can be answered, and goes back by itself', async () => {
    const talk = await working();
    await act(async () => talk.tell({ kind: 'stands', stands: 'asks-elsewhere' }));
    expect(await screen.findByTestId('acp-chat-terminal')).toHaveAttribute('data-needs', 'asks');
    await act(async () => talk.tell({ kind: 'stands', stands: 'works' }));
    expect(screen.queryByTestId('acp-chat-terminal')).toBeNull();
  });

  it('offers the terminal again after going back while Claude Code still asks there', async () => {
    const talk = await working();
    await act(async () => talk.tell({ kind: 'stands', stands: 'asks-elsewhere' }));
    expect(await screen.findByText('talk.terminal.asks')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('acp-chat-terminal-back'));
    expect(screen.queryByTestId('acp-chat-terminal')).toBeNull();
    expect(screen.getByTestId('acp-chat-needs-terminal')).toHaveTextContent('talk.away.asks');
    talk.next.send = { kind: 'refused', code: 'talk-send-agent-asks' };
    say('And the rest.');
    await waitFor(() => expect(box().value).toBe('And the rest.'));
    expect(screen.queryByTestId('acp-chat-talk-notice'), 'it is said once').toBeNull();
    fireEvent.click(within(screen.getByTestId('acp-chat-needs-terminal')).getByRole('button'));
    expect(screen.getByTestId('acp-chat-terminal')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-chat-needs-terminal')).toBeNull();
  });

  it('shows every message that waits, also while another is refused', async () => {
    const talk = await working();
    for (const text of ['And the rest.', 'Then the map.']) {
      say(text);
      await waitFor(() => expect(talk.did.sent.at(-1)?.text).toBe(text));
      await act(async () => talk.waits(text));
    }
    talk.next.send = { kind: 'refused', code: 'talk-send-menu-stands' };
    say('One more.');
    await waitFor(() => expect(box().value).toBe('One more.'));
    expect(screen.getAllByTestId('talk-under-way').map((row) => row.textContent)).toEqual(['And the rest.next', 'Then the map.next']);
    await act(async () => { talk.finish(); talk.goOn(); });
    await waitFor(() => expect(screen.queryByTestId('talk-under-way')).toBeNull());
    expect(screen.getAllByText('And the rest.')).toHaveLength(1);
    expect(screen.getAllByText('Then the map.')).toHaveLength(1);
  });

  it.each<[string, Parameters<StandinTalk['ask']>[1], string]>([['a plan', { kind: 'plan', plan: 'Read.' }, 'status.asked'], ['a choice', CHOICE, 'status.asked'], ['a write', { kind: 'write', file: '/vault/a.md', text: 'x', others: [] }, 'status.awaiting']])('says of %s what it waits for', async (_, what, words) => {
    const talk = await working();
    await act(async () => talk.ask('p', what));
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('is named by the program the person installed, never by the adapter', async () => {
    const talk = standinTalk();
    at.talk = talk;
    render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" mcpServers={[]} runtimes={[{ id: 'claude-acp', label: 'Claude Agent' }, { id: 'codex-acp', label: 'Codex' }] as never} resumeLatest={false} />);
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('Claude Code');
    expect(screen.getByTestId('acp-chat-panel')).not.toHaveTextContent('Claude Agent');
  });
});
