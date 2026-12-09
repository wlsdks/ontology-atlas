import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rememberOfferedModels } from '@/features/acp-session/model/session-choices/remembered-choices';
import {
  readAgentDefaults,
  resetAgentDefaults,
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
} from '@/shared/lib/preferences/agent-default-preferences';

import { AgentDefaultsSettings } from './AgentDefaultsSettings';

const scan = vi.hoisted(() => ({ fast: [] as unknown[], full: [] as unknown[] }));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: (options?: { probeLogin?: boolean }) => Promise.resolve(options?.probeLogin ? scan.full : scan.fast),
}));
vi.mock('use-intl', () => ({
  useTranslations: (namespace: string) => (key: string, values?: Record<string, string>) =>
    values ? `${namespace}.${key}(${Object.values(values).join(',')})` : `${namespace}.${key}`,
}));

const runtime = (id: string, label: string, over: Record<string, unknown> = {}) => ({
  id,
  label,
  state: 'ready',
  verified: true,
  isolated: true,
  ...over,
});

const CLAUDE = runtime('claude-acp', 'Claude Code');
const CODEX = runtime('codex-acp', 'Codex', { isolated: false });

async function renderSettled() {
  render(<AgentDefaultsSettings />);
  await act(async () => {});
}

function pick(selectTestId: string, optionText: string) {
  fireEvent.click(screen.getByTestId(selectTestId));
  const listbox = screen.getByTestId(`${selectTestId}-listbox`);
  fireEvent.click(within(listbox).getByText(optionText));
}

beforeEach(() => {
  window.localStorage.clear();
  resetAgentDefaults();
  scan.fast = [];
  scan.full = [CLAUDE, CODEX];
});

describe('AgentDefaultsSettings', () => {
  it('lists Automatic and each guarded agent with its readiness, and stores a pick', async () => {
    scan.full = [CLAUDE, runtime('codex-acp', 'Codex', { state: 'login-needed', isolated: false }), runtime('other', 'Other', { isolated: false })];
    await renderSettled();
    fireEvent.click(screen.getByTestId('app-settings-agent-default-conversation-select'));
    const listbox = screen.getByTestId('app-settings-agent-default-conversation-select-listbox');
    const options = within(listbox).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual([
      'agentDefaults.automaticagentDefaults.automaticOption',
      'Claude CodeagentDefaults.stateReady',
      'CodexagentDefaults.stateSignIn',
    ]);
    fireEvent.click(within(listbox).getByText('Claude Code'));
    expect(readAgentDefaults().conversation.runtime).toBe('claude-acp');
  });

  it('says a chosen default is not ready and names the agent used meanwhile', async () => {
    scan.full = [CLAUDE, runtime('codex-acp', 'Codex', { state: 'login-needed', isolated: false })];
    writeConversationRuntimeDefault('codex-acp');
    await renderSettled();
    expect(screen.getByTestId('app-settings-agent-default-conversation').textContent).toContain(
      'agentDefaults.notReadyCaption(Claude Code)',
    );
  });

  it('keeps a default that is not on this computer visible as such', async () => {
    writeConversationRuntimeDefault('gone-acp');
    await renderSettled();
    expect(screen.getByTestId('app-settings-agent-default-conversation-select').textContent).toContain('gone-acp');
    expect(screen.getByTestId('app-settings-agent-default-conversation').textContent).toContain('notReadyCaption');
  });

  it('offers the models the chosen agent last listed, and none before an agent is chosen', async () => {
    rememberOfferedModels('codex-acp', [{ id: 'gpt-large', name: 'GPT Large' }]);
    await renderSettled();
    expect(screen.getByTestId('app-settings-agent-default-model-select')).toBeDisabled();

    act(() => writeConversationRuntimeDefault('codex-acp'));
    pick('app-settings-agent-default-model-select', 'GPT Large');
    expect(readAgentDefaults().conversation).toEqual({ runtime: 'codex-acp', model: 'gpt-large' });
    expect(screen.getByTestId('app-settings-agent-default-model').textContent).toContain('modelChosenCaption(Codex,GPT Large)');
  });

  it('stores the automations agent apart from the conversation agent', async () => {
    await renderSettled();
    pick('app-settings-agent-default-automations-select', 'Codex');
    expect(readAgentDefaults()).toEqual({
      conversation: { runtime: 'automatic', model: 'automatic' },
      automations: { runtime: 'codex-acp' },
    });
  });

  it('shows a reset only once something differs from automatic, and it restores automatic', async () => {
    await renderSettled();
    expect(screen.queryByTestId('app-settings-agent-defaults-reset')).toBeNull();
    act(() => {
      writeConversationRuntimeDefault('codex-acp');
      writeConversationModelDefault('gpt-large');
    });
    fireEvent.click(screen.getByTestId('app-settings-agent-defaults-reset'));
    expect(readAgentDefaults().conversation).toEqual({ runtime: 'automatic', model: 'automatic' });
    expect(screen.queryByTestId('app-settings-agent-defaults-reset')).toBeNull();
  });
});
