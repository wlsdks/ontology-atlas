import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../../model/monitor.fixture';

const SESSION = sessionOf(1);
const WORKTREE = '/sample/repo/.claude/worktrees/feat-sample-1';

/** As Rust answers with two code folders: a path is one file only when its folder is said. */
vi.mock('@/features/vault-ontology', async original => ({
  ...(await original<object>()),
  useFileConcepts: (paths: readonly string[], from: string | null) => new Map<string, FileAnswer>(paths.map(path => [path, from === WORKTREE
    ? { kind: 'touches', marks: [{ concept: 'capability:pay', note: 'capabilities/pay', reason: { kind: 'path' } }] }
    : { kind: 'not-looked-at', why: 'several-folders' }])),
}));
vi.mock('@/entities/vault-session', async original => ({ ...(await original<object>()), useOpenFolderManifest: () => ({ docs: [{ slug: 'capabilities/pay', title: 'Pay' }] }) }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { SessionsTab } = await import('./SessionsTab');

it('names the concepts that cite the uncommitted files of the session, read from its own worktree', () => {
  const activity = { uncommitted: 1, files: [{ path: 'src/pay.ts', changedAt: FIXTURE_NOW_MS / 1000 }], commits: [], onBase: true } as unknown as WorktreeActivity;
  const worktree = { id: SESSION.agent.worktreeId, path: WORKTREE } as WorktreeRow;
  // The agent may run in a folder inside its worktree, and Git names the files from the top.
  const session = sessionOf(1, { folder: `${WORKTREE}/packages/web` });
  render(
    <IntlProvider locale="en" messages={en}>
      <SessionsTab monitor={monitorOf({ map: 'same', sessions: [session], worktrees: [worktree], activity: new Map([[worktree.id, activity]]) })} />
    </IntlProvider>,
  );
  expect(screen.getByTestId('monitor-opened-concepts')).toHaveTextContent('Pay1 file not committed');
});
