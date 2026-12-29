import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';

import en from '../../../../messages/en.json';

import { claudeVersions } from '@/shared/lib/agent-chat/claude-versions';
import type { TalkSessionChoices } from '../model/session-choices/talk-session-choices';
import { OFFERED_UNASKED } from '../model/talk/models-of-talk';
import { modelsTold } from '../model/talk/models-told';
import { pageTalkWire } from '../model/talk/page-talk-wire';
import { AnswererChoice } from './AnswererChoice';

const words = en.agentTalk.answerer;
const CLAUDE = OFFERED_UNASKED['claude-code'];
const choices: TalkSessionChoices = {
  models: [{ id: 'the-persons', name: '', description: null }, ...CLAUDE.models], currentModelId: 'opus', answers: null, efforts: CLAUDE.efforts, currentEffort: 'high',
  modes: [], currentModeId: null, unverifiedModeIds: [], droppedModeCount: 0,
};
const luna = { id: 'luna', name: 'Luna', efforts: ['low'] };
const did = { chooseModel: vi.fn(), chooseEffort: vi.fn(), onPickAgent: vi.fn(), onPickDirect: vi.fn() };

function open(props: Partial<ComponentProps<typeof AnswererChoice>> = {}, talkChoices = choices) {
  render(
    <IntlProvider locale="en" messages={en}>
      <AnswererChoice
        testId="who" folder="/vault" runtimes={[{ id: 'claude-acp', label: 'Claude Agent' }, { id: 'codex-acp', label: 'Codex' }]}
        talk={{ runtimeId: 'claude-acp', label: 'Claude Agent', opened: 'talk-1', choices: talkChoices, chooseModel: did.chooseModel, chooseEffort: did.chooseEffort }}
        isBusy={false} leaving="goes-on" direct={[{ provider: 'anthropic', label: 'Anthropic', kind: 'API key' }]} provider={null}
        onPickAgent={did.onPickAgent} onPickDirect={did.onPickDirect} note="It goes to Claude Code." {...props}
      />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('who'));
}
const group = (name: string) => screen.getByRole('group', { name });
const rows = (name: string) => within(group(name)).getAllByRole('option').map((row) => row.textContent);

afterEach(() => {
  modelsTold.forget();
  claudeVersions.forget();
  vi.clearAllMocks();
});

describe('who answers', () => {
  it('lists every agent with its models, and shows which one answers and how long it thinks', () => {
    open();
    expect(screen.getByTestId('who')).toHaveTextContent(`Claude Code${'Opus'}${words.effort.high}`);
    expect(rows('Claude Code')).toEqual([words.unnamed, 'Opus', 'Sonnet', 'Haiku', 'Fable']);
    expect(rows('Codex')).toEqual([words.unnamed]);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Opus');
    expect(screen.getByRole('option', { selected: true })).toHaveFocus();
  });

  it('says the version of a Claude model once a session on this computer ran on it', () => {
    claudeVersions.note('claude-opus-5-6');
    open();
    expect(rows('Claude Code')).toEqual([words.unnamed, 'Opus 5.6', 'Sonnet', 'Haiku', 'Fable']);
    expect(screen.getByTestId('who')).toHaveTextContent('Opus 5.6');
    expect(screen.getByText(words.newestOfEach)).toBeInTheDocument();
  });

  it('names the models of an account once its program told them, the one it takes by itself first of all by name', async () => {
    await modelsTold.ask({ models: async () => ({ models: [luna, { id: 'small', name: 'Small', efforts: [] }], answers: luna, standsIn: null }) }, 'codex', '/vault');
    open();
    expect(rows('Codex')).toEqual([`Luna${words.default}`, 'Small']);
    fireEvent.click(within(group('Codex')).getByRole('option', { name: /Small/ }));
    expect(did.onPickAgent).toHaveBeenCalledWith('codex-acp', 'small');
    expect(screen.getByTestId('who')).toHaveAttribute('aria-expanded', 'false');
  });

  it('names the account that answers on the heading of Claude Code alone, and nothing where there is one', async () => {
    const asked = vi.spyOn(pageTalkWire, 'account').mockResolvedValue({ kind: 'of-the-list', name: 'Work' });
    open();
    expect(await within(group('Claude Code')).findByText(`Work · ${words.newestOfEach}`)).toBeInTheDocument();
    expect(asked).toHaveBeenLastCalledWith({ folder: '/vault', fix: null }, 'talk-1');
    expect(group('Codex')).not.toHaveTextContent('Work');

    for (const [name, shown] of [[null, words.terminalAccount], ['Home', 'Home']] as const) {
      asked.mockResolvedValue({ kind: 'the-terminals', name });
      fireEvent.click(screen.getByTestId('who'));
      fireEvent.click(screen.getByTestId('who'));
      expect(await within(group('Claude Code')).findByText(`${shown} · ${words.newestOfEach}`)).toBeInTheDocument();
    }

    asked.mockResolvedValue(null);
    fireEvent.click(screen.getByTestId('who'));
    fireEvent.click(screen.getByTestId('who'));
    await act(async () => {});
    expect(group('Claude Code').firstElementChild).toHaveTextContent(new RegExp(`^Claude Code${words.newestOfEach}$`));
    asked.mockRestore();
  });

  it('stays open at another model of the same agent, so that its thinking can follow', () => {
    open();
    fireEvent.click(screen.getByRole('option', { name: 'Sonnet' }));
    expect(did.chooseModel).toHaveBeenCalledWith('sonnet');
    fireEvent.click(screen.getByRole('radio', { name: words.effort.max }));
    expect(did.chooseEffort).toHaveBeenLastCalledWith('max');
    fireEvent.click(screen.getByRole('radio', { name: words.default }));
    expect(did.chooseEffort).toHaveBeenLastCalledWith(null);
    expect(screen.getByTestId('who')).toHaveAttribute('aria-expanded', 'true');
  });

  it('holds the agent that works, says so, and lets another one be picked meanwhile', () => {
    open({ isBusy: true });
    expect(group('Claude Code')).toHaveTextContent(words.afterTurn);
    fireEvent.click(screen.getByRole('option', { name: 'Sonnet' }));
    fireEvent.click(screen.getByRole('option', { name: /Anthropic/ }));
    expect([did.chooseModel, did.onPickDirect].map(({ mock }) => mock.calls)).toEqual([[], []]);
    fireEvent.click(within(group('Codex')).getByRole('option'));
    expect(did.onPickAgent).toHaveBeenCalledWith('codex-acp', null);
  });

  it('says that a pick stops the answer where the turn cannot go on without its screen', () => {
    open({ isBusy: true, leaving: 'ends' });
    expect(group('Codex')).toHaveTextContent(words.anotherEnds);
  });

  it('claims nothing about how long a model thinks before the program told of its models', async () => {
    const codex = { runtimeId: 'codex-acp', label: 'Codex', opened: null, choices: { ...choices, models: [], currentModelId: 'the-persons', efforts: [], currentEffort: null }, chooseModel: did.chooseModel, chooseEffort: did.chooseEffort };
    open({ talk: codex });
    const sheet = screen.getByTestId('who-sheet');
    expect(sheet).toHaveTextContent('Codex has not listed its models yet');
    expect(sheet).not.toHaveTextContent(words.effortHint);
    // The press asked the page's own wire, which has no app to answer here.
    await act(async () => new Promise((done) => setTimeout(done)));
    await act(() => modelsTold.ask({ models: async () => ({ models: [luna], answers: null, standsIn: null }) }, 'codex', '/vault'));
    expect(sheet).toHaveTextContent(words.effortNone);
  });

  it('is walked by the arrow keys over all agents', () => {
    open();
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    press('End');
    expect(document.activeElement).toHaveTextContent('Anthropic');
    press('ArrowUp');
    expect(group('Codex')).toContainElement(document.activeElement as HTMLElement);
    press('Home');
    expect(document.activeElement).toHaveTextContent(words.unnamed);
  });

  it('shows a step it has no word for as the program writes it', () => {
    open({}, { ...choices, efforts: ['low', 'ultra'], currentEffort: 'ultra' });
    expect(screen.getByRole('radio', { name: 'ultra' })).toBeChecked();
  });
});
