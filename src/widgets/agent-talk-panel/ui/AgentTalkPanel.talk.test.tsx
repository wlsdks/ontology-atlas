import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { box, resetPanel, talkNow, waitFor } from '@/tests/helpers/panel-over-talk';
import type { ClaudeInTalk } from '@/tests/helpers/claude-in-talk';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';
import { talkBoxes } from '@/features/talk-box';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { SECOND_TAP_MS } from '@/shared/lib/keyboard/stray-key';

import { panelBoxOf } from '../model/use-panel-talk';
import { AgentTalkPanel } from './AgentTalkPanel';

import en from '../../../../messages/en/agentTalk.json';
import ja from '../../../../messages/ja/agentTalk.json';
import ko from '../../../../messages/ko/agentTalk.json';
import zh from '../../../../messages/zh/agentTalk.json';

/** The panel over the person's own Claude Code in a terminal, with a stand-in that does only what a test tells it. */

const CHOICE = { kind: 'choice', questions: [{ text: 'Which one?', takesSeveral: false, options: [{ label: 'Left', description: '' }, { label: 'Right', description: '' }] }] } as never;

/** What the panel drawn next talks to: this file's stand-in alone, which takes up nothing by itself. */
const talksTo = (talk: StandinTalk) => {
  talkNow.claude = { talk, wire: talk.wire } as ClaudeInTalk;
};

afterEach(async () => {
  await resetPanel();
  writeAskBeforeEveryWrite(false);
});

const say = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.click(screen.getByTestId('talk-send'));
};

async function openTalkPanel(props: Partial<ComponentProps<typeof AgentTalkPanel>> = {}, talk = standinTalk()) {
  talksTo(talk);
  render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} {...props} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  return talk;
}

async function working(text = 'Tidy the notes.') {
  const talk = await openTalkPanel();
  say(text);
  await waitFor(() => expect(talk.did.opened).toHaveLength(1));
  await act(async () => talk.begin(text));
  return talk;
}

describe('a panel over Claude Code in a terminal', () => {
  const CHANGES_NOTHING = [[en, /changes nothing/], [ko, /아무것도 바꾸지 않아요/], [ja, /何も変更しません/], [zh, /不做任何修改/]] as const;
  type Suggestion = keyof typeof en.suggest;
  const offered = (Object.keys(en.suggest) as Suggestion[]).filter((kind) => typeof en.suggest[kind] === 'object' && 'because' in (en.suggest[kind] as object));
  it.each(offered)('lets the request of a row that promises to change nothing only read: %s', async (kind) => {
    const promises = CHANGES_NOTHING.map(([words, promise]) => promise.test((words.suggest[kind] as { because: string }).because));
    expect(new Set(promises).size, 'every language promises the same').toBe(1);
    const talk = await openTalkPanel({ suggestions: [{ kind: kind as never, params: { count: 2, slug: 'capabilities/billing', subject: 'Billing' } }] });
    fireEvent.click(screen.getByTestId(`talk-suggestion-${kind}`));
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]?.limit).toBe(promises[0] ? 'reads-only' : 'follows');
  });

  it('keeps the words in the box when it did not open, and says why', async () => {
    const talk = await openTalkPanel();
    talk.next.open = { kind: 'refused', why: 'talk-open-no-room' };
    say('Tidy the notes.');
    await screen.findByTestId('talk-error');
    expect(screen.getByTestId('talk-error')).toHaveAttribute('data-trouble', 'talkOpen');
    expect(box().value).toBe('Tidy the notes.');
    expect(box()).toBeEnabled();
    fireEvent.click(screen.getByTestId('talk-error-retry'));
    await waitFor(() => expect(screen.getByTestId('talk-send')).toBeEnabled());
    expect(talk.did.opened, 'nothing goes out again unasked').toHaveLength(1);
  });

  it('takes the words again at Send once what kept it from opening is gone', async () => {
    const talk = await openTalkPanel();
    talk.next.open = { kind: 'refused', why: 'talk-open-no-room' };
    say('Tidy the notes.');
    await screen.findByTestId('talk-error');
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(talk.did.opened).toHaveLength(2));
    await act(async () => talk.begin('Tidy the notes.'));
    expect(screen.queryByTestId('talk-error')).toBeNull();
    expect(box().value).toBe('');
  });

  it('offers a new conversation where this one cannot go on, and begins none by itself', async () => {
    const talk = await working();
    await act(async () => talk.finish());
    await act(async () => talk.tell({ kind: 'stands', stands: 'ended' }));
    talk.next.open = { kind: 'refused', why: 'talk-open-cannot-go-on' };
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    say('And the rest.');
    await waitFor(() => expect(screen.getByTestId('talk-error')).toHaveAttribute('data-trouble', 'talkGone'));
    expect(screen.queryByTestId('talk-error-retry')).toBeNull();
    expect(box().value).toBe('And the rest.');
    fireEvent.click(screen.getByTestId('talk-error-new'));
    await waitFor(() => expect(screen.queryByTestId('talk-error')).toBeNull());
    expect(box().value).toBe('And the rest.');
    expect(talk.did.opened).toHaveLength(2);
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(talk.did.opened.at(-1)?.conversation).toEqual({ kind: 'new' }));
  });

  it('asks before it goes on with one that is open in another terminal, and goes on here on that word', async () => {
    const talk = standinTalk();
    talk.keep('c-1', {}, { words: 'Tidy the notes' });
    await openTalkPanel({ resumeLatest: true }, talk);
    talk.next.open = { kind: 'refused', why: 'talk-open-runs-elsewhere' };
    say('And the rest.');
    expect(await screen.findByTestId('talk-error')).toHaveAttribute('data-trouble', 'talkElsewhere');
    expect(screen.queryByTestId('talk-error-retry')).toBeNull();
    expect(box().value).toBe('And the rest.');
    fireEvent.click(screen.getByTestId('talk-error-here-too'));
    await waitFor(() => expect(screen.queryByTestId('talk-error')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('talk-send')).toBeEnabled());
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(talk.did.opened.at(-1)?.conversation).toMatchObject({ kind: 'goes-on', opened: 'c-1', alsoElsewhere: true }));
  });

  it('opens the first conversation again from the list after a clear in its terminal', async () => {
    const talk = await working();
    const first = talk.did.opened[0]!.id;
    talk.relist(first, { terminal: null });
    talk.keep('c-2', {}, { terminal: 'terminal-1', words: 'After the clear' });
    await act(async () => talk.finish());
    fireEvent.click(await screen.findByTitle('history'));
    const row = (await screen.findAllByTestId('talk-history-item')).find(({ textContent }) => textContent?.includes('Tidy the notes.'));
    fireEvent.click(row!);
    await waitFor(() => expect(talk.did.shown).toEqual([first]));
  });

  it('says in the list which past chat Claude Code has no more, and offers a new one once it is opened', async () => {
    const talk = standinTalk();
    talk.keep('c-1', { hasUnheardPast: true }, { words: 'Tidy the notes', goesOn: 'gone' });
    talk.keep('c-2', {}, { words: 'Name the domains' });
    await openTalkPanel({}, talk);
    fireEvent.click(screen.getByTitle('history'));
    const rows = await screen.findAllByTestId('talk-history-item');
    expect(rows.map((row) => row.textContent?.includes('historyCannotGoOn.gone'))).toEqual([true, false]);
    fireEvent.click(rows[0]!);
    const card = await screen.findByTestId('talk-error');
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
    expect(screen.getByTestId('talk-notice')).toHaveTextContent('openTerminal');
  });

  it('offers no way to a terminal that stands there already, and goes on saying what was refused', async () => {
    const talk = await working();
    fireEvent.click(screen.getByTestId('talk-terminal-turn'));
    expect(await screen.findByTestId('talk-terminal')).toBeInTheDocument();
    talk.next.send = { kind: 'refused', code: 'talk-send-half-typed' };
    say('And the rest.');
    const notice = await screen.findByTestId('talk-notice');
    expect(within(notice).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByTestId('talk-terminal-back'));
    expect(within(screen.getByTestId('talk-notice')).getByRole('button')).toBeInTheDocument();
  });

  it('masks an opened original again once the terminal stood in place of the conversation', async () => {
    const talk = await working();
    await act(async () => {
      talk.add('w', { kind: 'words', text: 'Set TOKEN=abc123', shown: 'Set TOKEN=••••', told: null, heard: { kind: 'whole' } });
      talk.finish();
    });
    fireEvent.click(await screen.findByTestId('show-original'));
    expect(screen.getByTestId('talk-transcript')).toHaveTextContent('TOKEN=abc123');
    fireEvent.click(screen.getByTestId('talk-terminal-turn'));
    expect(await screen.findByTestId('talk-terminal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('talk-terminal-back'));
    expect(screen.getByTestId('talk-transcript')).toHaveTextContent('TOKEN=••••');
    expect(screen.getByTestId('show-original')).toBeInTheDocument();
  });

  it('draws a message once, also after its turn', async () => {
    const talk = await working();
    await act(async () => talk.finish());
    await waitFor(() => expect(screen.getByTestId('talk-send')).toBeInTheDocument());
    say('And the rest.');
    await waitFor(() => expect(talk.did.sent).toHaveLength(1));
    expect(screen.queryByTestId('talk-under-way')).toBeNull();
    await act(async () => talk.begin('And the rest.'));
    await act(async () => talk.finish());
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    expect(screen.queryByTestId('talk-under-way')).toBeNull();
    expect(screen.getAllByText('And the rest.')).toHaveLength(1);
  });

  it('answers a choice with what the person picked, and never before every question has an answer', async () => {
    const talk = await working();
    await act(async () => talk.ask('q', CHOICE));
    await screen.findByTestId('talk-choice-card');
    expect(screen.queryByTestId('talk-permission-allow')).toBeNull();
    expect(screen.getByTestId('talk-choice-send')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Right' }));
    fireEvent.click(screen.getByTestId('talk-choice-send'));
    await waitFor(() => expect(box()).toHaveFocus());
    await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'q', answer: { kind: 'choose', picked: [['Right']] } }]));
  });

  it('offers what Claude Code offers beside yes and no, and says a write outside the place of its screen', async () => {
    const talk = standinTalk();
    talksTo(talk);
    render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false} isOutsidePlace={() => true} />);
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    say('Run it');
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    await act(async () => talk.begin('Run it'));
    await act(async () => talk.ask('a1', { kind: 'command', command: 'npm test', description: null, inBackground: false, limitMs: null, others: [] }, { offers: [{ kind: 'rules', rules: ['Bash(npm test *)'], lasts: 'for-the-person-here' }] }));
    const offer = await screen.findByTestId('talk-permission-offer');
    expect(offer).toHaveTextContent('rules');
    expect(screen.getByTestId('talk-permission-outside-place')).toBeInTheDocument();
    expect(screen.getByTestId('talk-permission-allow')).toBeEnabled();
    fireEvent.click(offer);
    await waitFor(() => expect(talk.did.answers).toEqual([{ ask: 'a1', answer: { kind: 'allow-as-offered', offer: 0 } }]));
  });

  it('takes a plan by its own words, and says on Enter that the question comes first', async () => {
    const talk = await working();
    await act(async () => talk.ask('p', { kind: 'plan', plan: 'Read, then write.' }));
    expect(await screen.findByTestId('talk-permission-allow')).toHaveTextContent('plan.go');
    expect(screen.getByText('Read, then write.')).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: 'Wait.' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(await screen.findByTestId('talk-notice')).toBeInTheDocument();
    expect(talk.did.sent).toEqual([]);
    expect(box().value).toBe('Wait.');
    fireEvent.click(screen.getByTestId('talk-permission-reject'));
    await waitFor(() => expect(talk.answersTo('p')).toEqual(['refuse']));
  });

  it.each([['a permission', { kind: 'plan', plan: 'Read, then write.' }, 'talk-permission-reject'], ['a choice', CHOICE, 'talk-choice-skip']] as const)('sends no words by the second Enter of an answer to %s', async (_, what, press) => {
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
    await screen.findByTestId('talk-permission-card');
    expect(screen.getAllByTestId('talk-permission-argument').map(({ textContent }) => textContent)).toEqual(['to: everyone', `body: ${text}`]);
  });

  it('shows what a write sends beside its text', async () => {
    const talk = await working();
    await act(async () => talk.ask('c', { kind: 'write', file: '/vault/docs/a.md', text: 'x', others: [{ name: 'force', value: 'true' }] }));
    await screen.findByTestId('talk-permission-card');
    expect(screen.getAllByTestId('talk-permission-argument').map(({ textContent }) => textContent)).toEqual(['force: true']);
  });

  it('shows the terminal while only that can be answered, and goes back by itself', async () => {
    const talk = await working();
    await act(async () => talk.tell({ kind: 'stands', stands: 'asks-elsewhere' }));
    expect(await screen.findByTestId('talk-terminal')).toHaveAttribute('data-needs', 'asks');
    await act(async () => talk.tell({ kind: 'stands', stands: 'works' }));
    expect(screen.queryByTestId('talk-terminal')).toBeNull();
  });

  it('offers the terminal again after going back while Claude Code still asks there', async () => {
    const talk = await working();
    await act(async () => talk.tell({ kind: 'stands', stands: 'asks-elsewhere' }));
    expect(await screen.findByText(/^talk\.terminal\.asks/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('talk-terminal-back'));
    expect(screen.queryByTestId('talk-terminal')).toBeNull();
    expect(screen.getByTestId('talk-needs-terminal')).toHaveTextContent('talk.away.asks');
    talk.next.send = { kind: 'refused', code: 'talk-send-agent-asks' };
    say('And the rest.');
    await waitFor(() => expect(box().value).toBe('And the rest.'));
    expect(screen.queryByTestId('talk-notice'), 'it is said once').toBeNull();
    fireEvent.click(within(screen.getByTestId('talk-needs-terminal')).getByRole('button'));
    expect(screen.getByTestId('talk-terminal')).toBeInTheDocument();
    expect(screen.queryByTestId('talk-needs-terminal')).toBeNull();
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
    talksTo(talk);
    render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" mcpServers={[]} runtimes={[{ id: 'claude-acp', label: 'Claude Agent' }, { id: 'codex-acp', label: 'Codex' }] as never} resumeLatest={false} />);
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    expect(screen.getByTestId('agent-talk-panel')).toHaveTextContent('Claude Code');
    expect(screen.getByTestId('agent-talk-panel')).not.toHaveTextContent('Claude Agent');
  });
});

describe('a choice pressed in the row under the box', () => {
  const pick = async (list: string, option: string | RegExp) => {
    fireEvent.click(screen.getByTestId(list));
    fireEvent.click(await screen.findByRole('option', { name: option }));
  };

  it('plans alone from the next message on, before the first one and after another', async () => {
    const talk = await openTalkPanel();
    await pick('talk-mode', /modeName\.plan/);
    await waitFor(() => expect(screen.getByTestId('talk-mode')).toHaveTextContent('modeName.plan'));
    say('Plan it.');
    await waitFor(() => expect(talk.did.opened).toHaveLength(1));
    expect(talk.did.opened[0]).toMatchObject({ mode: 'plan' });
  });

  it('plans alone after a turn that is over', async () => {
    const talk = await working();
    await act(async () => talk.finish());
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    await pick('talk-mode', /modeName\.plan/);
    await waitFor(() => expect(talk.did.ended).toEqual(['terminal-1']));
    await waitFor(() => expect(screen.getByTestId('talk-mode')).toHaveTextContent('modeName.plan'));
  });
});
