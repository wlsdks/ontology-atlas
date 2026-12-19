import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import { rememberTool } from '@/features/acp-session';
import { consumeQueuedAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { addressOf, renderInAppRouter } from '@/tests/helpers/app-router';

import { MissedPress } from './MissedPress';

const detect = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({ detectAcpRuntimes: detect }));

const tool = (id: string, label: string, state = 'ready') => ({ id, label, state, verified: true, isolated: true });
const CLAUDE = tool('claude-acp', 'Claude Agent');
const CODEX = tool('codex-acp', 'Codex');
const VAULT = '/work/shop/atlas';
const NOW = new Date(2026, 11, 19, 12);

function Press({ docs }: { docs: readonly VaultDoc[] }) {
  const say = useTranslations('harness') as never;
  return <MissedPress place={{ vaultRoot: VAULT, repository: '/work/shop', docs }} say={say} />;
}

const show = (docs: readonly VaultDoc[] = []) =>
  renderInAppRouter(
    <IntlProvider locale="ko" messages={koMessages} now={NOW}>
      <Press docs={docs} />
    </IntlProvider>,
    { address: '/ko/architecture/?view=checks' },
  );
const button = () => screen.getByTestId('checks-missed-send');

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  detect.mockReset().mockResolvedValue([CLAUDE, CODEX]);
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

describe('MissedPress', () => {
  it('sends the shown request, as the person\'s turn, to the agent it names, and only on the press', async () => {
    rememberTool(VAULT, 'codex-acp');
    const { router } = await show();
    await waitFor(() => expect(screen.getByTestId('checks-missed')).toHaveTextContent('Codex'));
    expect(screen.getByTestId('checks-missed')).not.toHaveTextContent('Claude');
    expect(button()).toHaveTextContent('놓친 문제 찾기');
    expect(screen.getByTestId('checks-missed')).toHaveTextContent('2026-10-19 이후의 기록');
    fireEvent.click(screen.getByTestId('checks-missed-show'));
    const request = screen.getByTestId('checks-missed-request').textContent!;
    expect(request).toContain('2026-10-19부터');
    expect(request).toContain(`\`\`\`data\n${VAULT}/repeated-fixes\n\`\`\``);
    expect(sessionStorage).toHaveLength(0);

    await act(async () => fireEvent.click(button()));
    expect(consumeQueuedAgentChatIntent()).toEqual({ runtimeId: 'codex-acp', prompt: request, vaultRoot: VAULT, mode: 'send' });
    expect(addressOf(router)).toBe('/ko/topology/');
  });

  it('offers to look again from the last look once there is one', async () => {
    const overview = { path: 'repeated-fixes/overview.md', frontmatter: { repeated_fixes_schema: 'repeated-fixes-overview/v1', looks: ['2026-11-19'] } };
    await show([overview as unknown as VaultDoc]);
    await waitFor(() => expect(button()).toHaveTextContent('다시 찾아보기'));
    expect(screen.getByTestId('checks-missed')).toHaveTextContent('2026-11-19 이후의 기록');
    fireEvent.click(screen.getByTestId('checks-missed-show'));
    expect(screen.getByTestId('checks-missed-request')).toHaveTextContent('2026-11-19부터');
  });

  it('changes the button and sends nothing when the agent it named is gone by the press', async () => {
    const { router } = await show();
    await waitFor(() => expect(screen.getByTestId('checks-missed')).toHaveTextContent('Claude Agent'));
    detect.mockResolvedValue([{ ...CLAUDE, state: 'login-needed' }, CODEX]);
    await act(async () => fireEvent.click(button()));
    expect(screen.getByTestId('checks-missed')).toHaveTextContent('Codex');
    expect(screen.getByTestId('checks-missed')).not.toHaveTextContent('Claude');
    expect(sessionStorage).toHaveLength(0);
    expect(addressOf(router)).toBe('/ko/architecture/?view=checks');
  });

  it.each([
    ['none is on the computer', []],
    ['the only one is signed out', [{ ...CLAUDE, state: 'login-needed' }]],
    ['its sign-in cannot be told', [{ ...CLAUDE, state: 'login-unknown' }]],
    ['the app cannot stop its writes', [{ ...tool('other-acp', 'Other'), isolated: false }]],
  ])('leads to Agents, with no button and no request, when %s', async (_, found) => {
    detect.mockResolvedValue(found);
    await show();
    const connect = await screen.findByTestId('checks-missed-connect');
    expect(connect).toHaveAttribute('href', '/ko/agents/');
    expect(screen.queryByTestId('checks-missed-send')).toBeNull();
    expect(screen.queryByTestId('checks-missed-show')).toBeNull();
    expect(screen.getByTestId('checks-missed')).toHaveTextContent('Claude Code나 Codex가 필요해요.');
  });
});
