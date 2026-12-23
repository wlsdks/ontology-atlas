import { fireEvent, render, screen } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const log = vi.hoisted(() => ({ exists: false }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ tauriVaultFileExists: async () => log.exists }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  revealTauriVaultFile: async () => {
    throw new Error('not found');
  },
}));

import en from '../../../../messages/en.json';
import { directConnection } from '../model/direct-connection';
import { AgentConnectionBlock } from './AgentConnectionBlock';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'vaultAgentPanel' });

const block = (connection: ReturnType<typeof directConnection>) => (
  <IntlProvider locale="en" messages={en}>
    <AgentConnectionBlock connection={connection} vaultPath="/vault" auditCount={0} />
  </IntlProvider>
);

function renderFor(connection: ReturnType<typeof directConnection>) {
  render(block(connection));
  return {
    kind: screen.getByTestId('agent-connection-identity').dataset.connectionKind,
    note: screen.getByTestId('agent-connection-note').textContent,
    badge: screen.queryByTestId('agent-connection-badge')?.textContent ?? null,
  };
}

beforeEach(() => {
  log.exists = false;
});

describe('AgentConnectionBlock says where what the agent reads goes', () => {
  it('a vendor key: to its host, with the key', () => {
    expect(renderFor(directConnection('anthropic', null))).toEqual({
      kind: 'key',
      note: t('connection.noteKey', { host: 'api.anthropic.com' }),
      badge: t('connection.badgeKey'),
    });
  });

  it('a local model on this computer: no further', () => {
    expect(renderFor(directConnection('local', { baseUrl: 'http://localhost:11434', model: 'qwen3:8b' }))).toEqual({
      kind: 'local',
      note: t('connection.noteLocal', { host: 'localhost:11434' }),
      badge: t('connection.badgeLocal'),
    });
    expect(screen.getByTestId('agent-connection-model')).toHaveTextContent('qwen3:8b');
  });

  it('a model at another address: off this computer, never "no further"', () => {
    const shown = renderFor(directConnection('local', { baseUrl: 'http://gpu-box.lan:11434', model: 'qwen3:8b' }));
    expect(shown).toEqual({
      kind: 'local',
      note: t('connection.noteAddress', { host: 'gpu-box.lan:11434' }),
      badge: t('connection.badgeAddress'),
    });
  });

  it('nothing connected: nothing is sent, and no log is offered though one exists', async () => {
    log.exists = true;
    const { rerender } = render(block(directConnection('anthropic', null)));
    await screen.findByTestId('agent-connection-log');
    rerender(block(directConnection(null, null)));
    expect(screen.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'none');
    expect(screen.getByTestId('agent-connection-note')).toHaveTextContent(t('connection.noneNote'));
    expect(screen.queryByTestId('agent-connection-badge')).toBeNull();
    expect(screen.queryByTestId('agent-connection-log')).toBeNull();
  });

  it('a log Finder would not show: says so under the button', async () => {
    log.exists = true;
    renderFor(directConnection('anthropic', null));
    fireEvent.click(await screen.findByTestId('agent-connection-log'));
    expect(await screen.findByText(t('connection.logRevealFailed'), { exact: false })).toBe(screen.getByTestId('agent-connection-note'));
  });
});
