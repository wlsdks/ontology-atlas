import { render, screen } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { directConnection } from '../model/direct-connection';
import { AgentConnectionBlock } from './AgentConnectionBlock';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'vaultAgentPanel' });

function renderFor(connection: ReturnType<typeof directConnection>) {
  render(
    <IntlProvider locale="en" messages={en}>
      <AgentConnectionBlock connection={connection} vaultPath="/vault" />
    </IntlProvider>,
  );
  return {
    kind: screen.getByTestId('agent-connection-identity').dataset.connectionKind,
    note: screen.getByTestId('agent-connection-note').textContent,
    badge: screen.queryByTestId('agent-connection-badge')?.textContent ?? null,
  };
}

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

  it('nothing connected: nothing is sent', () => {
    expect(renderFor(directConnection(null, null))).toEqual({ kind: 'none', note: t('connection.noneNote'), badge: null });
    expect(screen.queryByTestId('agent-connection-log')).not.toBeInTheDocument();
  });
});
