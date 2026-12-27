/** On Work, an arriving request puts the keyboard on Deny, so a key pressed without reading allows nothing. */
import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import type { WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';
import { useMonitor } from '../../model/use-monitor';
import { WaitCard } from './WaitCard';

vi.mock('@/shared/lib/work-status/tauri-work-status', async original => ({
  ...(await original<object>()),
  ...(await import('@/tests/helpers/late-read')).asReplies({ readAgentSessions: async () => ({ status: 'read' as const, readSerial: 1, rows: [] }) }),
  setAgentSessionsRead: async () => undefined,
  setSessionNamesRead: async () => undefined,
}));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => () => undefined }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));

const snapshot = {
  root: '/repo', repository: 'repo', baseBranch: 'main', agentProcessesRead: { kind: 'known' }, loadRead: { kind: 'known' },
  worktrees: [{
    id: 'main', path: '/repo', branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'ahead', ahead: 0,
    lastCommitAt: 1, lastCommitAuthor: null, lock: null, acpAgents: [{ pid: 77, tool: 'claudeCode' }], agentProcesses: [],
  }],
} as unknown as WorkStatusSnapshot;

function Work() {
  const { sessions, actions } = useMonitor({ root: '/repo', snapshot, vaultRoot: '/repo', codeFolder: null, search: {} });
  const ask = sessions.map(session => session.agent.ask).find(held => held?.kind === 'atlas');
  return <><textarea aria-label="new task" />{ask ? <WaitCard ask={ask} actions={actions} seeCommits={null} /> : null}</>;
}
const show = () => render(<IntlProvider locale="en" messages={en}><Work /></IntlProvider>);
const arrives = () => act(async () => {
  chatWaits.open('s:1', { agent: 'Claude Code', folderName: 'repo', folderRoot: '/repo', agentPid: 77, since: 1, ask: null, answer: { kind: 'outsideAccess', path: '/etc/hosts' } });
});

afterEach(() => { chatWaits.reset(); });

it('puts the focus on Deny when a request arrives and nothing else holds it', async () => {
  show();
  await arrives();
  expect(screen.getByTestId('running-ask-deny')).toHaveFocus();
});

it('leaves the focus where the person types', async () => {
  show();
  screen.getByLabelText('new task').focus();
  await arrives();
  expect(screen.getByTestId('running-ask-deny')).toBeInTheDocument();
  expect(screen.getByLabelText('new task')).toHaveFocus();
});
