import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { readAcpTrouble } from '@/features/acp-session';

import type { ChatT } from './chat-panel-props';
import { ErrorCard } from './ErrorCard';
import { ProgramOfPanel } from './talk/program-context';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to, params: _params, search, ...rest }: { children: React.ReactNode; to: string; params?: unknown; search?: { mcp?: string } }) => <a href={`${to}${search?.mcp ?? ''}`} {...rest}>{children}</a> }));
vi.mock('use-intl', () => ({ useTranslations: () => Object.assign((key: string) => key, { has: () => false }) }));

afterEach(cleanup);

const t = ((key: string) => key) as unknown as ChatT;
const AUTH_ERROR = 'Internal error: Failed to authenticate: OAuth session expired (authentication_failed)';
const did = { onNewChat: vi.fn(), onHereToo: vi.fn(), onOpenTerminal: vi.fn(), onRetry: vi.fn() };

function renderCard(error: string, program: 'claude-code' | 'codex' = 'claude-code') {
  render(
    <ProgramOfPanel.Provider value={program}>
      <ErrorCard t={t} error={error} trouble={readAcpTrouble(error)} canChooseAnotherTool={false} failedAgain={false} begun={false} areWordsBack={false} retryDisabled={false} {...did} />
    </ProgramOfPanel.Provider>,
  );
  return screen.getByTestId('acp-chat-error');
}

it.each([['claude-code', 'trouble.auth.hint'], ['codex', 'trouble.auth.hintCodex']] as const)('says how to sign in to %s, with its terminal one press away', (program, hint) => {
  expect(renderCard(AUTH_ERROR, program)).toHaveTextContent(hint);
  fireEvent.click(screen.getByTestId('talk-box-open-terminal'));
  expect(did.onOpenTerminal).toHaveBeenCalledOnce();
  did.onOpenTerminal.mockClear();
});

it('offers a new chat in place of a retry where the program cannot go on', () => {
  renderCard('talk-open:talk-open-cannot-go-on');
  expect(screen.getByTestId('acp-chat-error-new')).toBeInTheDocument();
  expect(screen.queryByTestId('acp-chat-error-retry')).toBeNull();
  expect(screen.queryByTestId('talk-box-open-terminal')).toBeNull();
});

it.each([
  ['not-begun-no-program', '/$locale/agents/'],
  ['talk-open-connector-changed', '/$locale/agents/connectors'],
  ['talk-open-connector-secret-missing', '/$locale/agents/connectors'],
])('links to where Agents mends %s', (why, href) => {
  renderCard(`talk-open:${why}`);
  expect(screen.getByTestId('acp-chat-error-agents')).toHaveAttribute('href', href);
});

it('has no link for a failure that Agents cannot mend', () => {
  renderCard('talk-open:talk-open-too-long');
  expect(screen.queryByTestId('acp-chat-error-agents')).toBeNull();
});
