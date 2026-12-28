import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { readTalkTrouble } from '@/features/agent-talk';

import type { ChatT } from './chat-panel-props';
import { ErrorCard } from './ErrorCard';
import { ProgramOfPanel } from './talk/program-context';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to, params: _params, search, ...rest }: { children: React.ReactNode; to: string; params?: unknown; search?: { mcp?: string } }) => <a href={`${to}${search?.mcp ?? ''}`} {...rest}>{children}</a> }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => ({ account: { kind: 'of-the-list', name: 'Work' } }) }));
vi.mock('use-intl', () => ({ useTranslations: () => Object.assign((key: string) => key, { has: () => false }) }));

afterEach(cleanup);

const t = ((key: string, { account }: { account?: string } = {}) => (account ? `${key} ${account}` : key)) as unknown as ChatT;
const AUTH_ERROR = 'Internal error: Failed to authenticate: OAuth session expired (authentication_failed)';
const did = { onNewChat: vi.fn(), onHereToo: vi.fn(), onOpenTerminal: vi.fn(), onRetry: vi.fn(), onChooseModel: vi.fn() };

function renderCard(error: string, program: 'claude-code' | 'codex' = 'claude-code', models: { id: string; name: string }[] = []) {
  render(
    <ProgramOfPanel.Provider value={program}>
      <ErrorCard t={t} error={error} trouble={readTalkTrouble(error)} folder="/vault" fix={null} opened="talk-1" canChooseAnotherTool={false} failedAgain={false} begun={false} areWordsBack={false} retryDisabled={false} models={models} {...did} />
    </ProgramOfPanel.Provider>,
  );
  return screen.getByTestId('talk-error');
}

it.each([['claude-code', 'trouble.auth.hint'], ['codex', 'trouble.auth.hintCodex']] as const)('says how to sign in to %s, with its terminal one press away', (program, hint) => {
  expect(renderCard(AUTH_ERROR, program)).toHaveTextContent(hint);
  fireEvent.click(screen.getByTestId('talk-box-open-terminal'));
  expect(did.onOpenTerminal).toHaveBeenCalledOnce();
  did.onOpenTerminal.mockClear();
});

it('offers a new chat in place of a retry where the program cannot go on', () => {
  renderCard('talk-open:talk-open-cannot-go-on');
  expect(screen.getByTestId('talk-error-new')).toBeInTheDocument();
  expect(screen.queryByTestId('talk-error-retry')).toBeNull();
  expect(screen.queryByTestId('talk-box-open-terminal')).toBeNull();
});

it.each([
  ['not-begun-no-program', '/$locale/agents/'],
  ['talk-open-account-folder-gone', '/$locale/agents/'],
  ['talk-open-connector-changed', '/$locale/agents/connectors'],
  ['talk-open-connector-secret-missing', '/$locale/agents/connectors'],
])('links to where Agents mends %s', (why, href) => {
  renderCard(`talk-open:${why}`);
  expect(screen.getByTestId('talk-error-agents')).toHaveAttribute('href', href);
});

it('has no link for a failure that Agents cannot mend', () => {
  renderCard('talk-open:talk-open-too-long');
  expect(screen.queryByTestId('talk-error-agents')).toBeNull();
});

it('names the account on which nothing was started', async () => {
  renderCard('talk-open:talk-open-account-is-another');
  expect(await screen.findByText(/trouble\.talkOpen\.account Work/)).toBeInTheDocument();
});

const NO_SUCH_MODEL = "The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account.";

it('offers the models of the account in place of a retry where the model is not one of them', () => {
  expect(readTalkTrouble(NO_SUCH_MODEL).kind).toBe('model');
  expect(renderCard(NO_SUCH_MODEL, 'codex', [{ id: 'gpt-6-luna', name: 'GPT-6-Luna' }])).toHaveTextContent('trouble.model.pick');
  expect(screen.queryByTestId('talk-error-retry')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'GPT-6-Luna' }));
  expect(did.onChooseModel).toHaveBeenCalledWith('gpt-6-luna');
});

it('says where to pick a model while the account told none', () => {
  expect(renderCard(NO_SUCH_MODEL, 'codex')).toHaveTextContent('trouble.model.hint');
  expect(screen.getByTestId('talk-error-retry')).toBeInTheDocument();
});
