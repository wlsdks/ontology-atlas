import { fireEvent, render, screen } from '@testing-library/react';
import { noteText, projectSourceProgram } from '@/tests/helpers/project-source-program';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { ProjectSourceRuntime } from '@/features/project-source-binding';
import type { ProjectSourceInspection } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';

import { HarnessConnectSource } from './HarnessConnectSource';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const nodes: KnowledgeGraphNode[] = [
  { id: 'project:music', kind: 'project', title: 'Music', agentSlug: 'music', projectIds: [], evidenceIds: ['music'], lastApprovedAt: new Date(0), lastApprovedBy: 'test' },
];
const docs: VaultDoc[] = [
  { slug: 'music', path: 'music.md', title: 'Music', tags: [], frontmatter: { kind: 'project', title: 'Music' }, updatedAt: '2026-08-02', linksOut: [] },
];
const inspection: ProjectSourceInspection = {
  rootPath: '/private/work/music',
  sourceId: 'source-music',
  kind: 'git',
  revision: 'abc123',
  fingerprint: 'git:abc123:clean',
  dirty: false,
  truncated: false,
  files: ['src/play.ts'],
};

const VAULT_PATH = '/private/work/music/docs/ontology';
const vaultHandle = { name: 'music' } as FileSystemDirectoryHandle;

vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: { nodes }, error: null }),
}));

/** The app's commands over the document above, answered by the Rust the app runs. */
function runtime(overrides: Partial<ProjectSourceRuntime>, inspect = async (_rootPath: string): Promise<ProjectSourceInspection | null> => inspection): ProjectSourceRuntime {
  const files = new Map(docs.map((doc) => [doc.path, noteText(doc.frontmatter)]));
  const { read, propose, measure } = projectSourceProgram({ files, inspect });
  return { pickRoot: async () => inspection.rootPath, rootPathOf: () => VAULT_PATH, read, propose, measure, restoreFocus: () => {}, ...overrides };
}

function renderStage(input: { projectSlug: string | null; runtime: ProjectSourceRuntime; onConnected?: () => void }) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <HarnessConnectSource vaultHandle={vaultHandle} projectSlug={input.projectSlug} docs={docs} onConnected={input.onConnected ?? (() => {})} runtime={input.runtime} />
    </IntlProvider>,
  );
}

describe('the Harness tab with no connected repository', () => {
  it('names the repository that holds the opened folder and connects it in one press', async () => {
    const pickRoot = vi.fn(async () => inspection.rootPath);
    const onConnected = vi.fn();
    renderStage({ projectSlug: 'music', onConnected, runtime: runtime({ pickRoot }) });

    const connect = await screen.findByTestId('harness-connect-found');
    expect(connect).toHaveTextContent('music');
    fireEvent.click(connect);

    await waitFor(() => expect(onConnected).toHaveBeenCalled());
    expect(pickRoot).not.toHaveBeenCalled();
  });

  it('opens the folder picker in place when no repository holds the opened folder', async () => {
    const pickRoot = vi.fn(async () => inspection.rootPath);
    const onConnected = vi.fn();
    renderStage({ projectSlug: 'music', onConnected, runtime: runtime({ pickRoot }, async (rootPath) => (rootPath === VAULT_PATH ? { ...inspection, rootPath, kind: 'folder' } : inspection)) });

    const pick = await screen.findByTestId('harness-connect-pick');
    await waitFor(() => expect(pick).toBeEnabled());
    expect(screen.queryByTestId('harness-connect-found')).toBeNull();
    fireEvent.click(pick);

    await waitFor(() => expect(onConnected).toHaveBeenCalled());
    expect(pickRoot).toHaveBeenCalledTimes(1);
  });

  it('says so and keeps both ways open when the folder cannot be measured', async () => {
    const inspect = vi.fn(async (rootPath: string) => (rootPath === inspection.rootPath ? null : inspection));
    const onConnected = vi.fn();
    renderStage({ projectSlug: 'music', onConnected, runtime: runtime({}, inspect) });

    fireEvent.click(await screen.findByTestId('harness-connect-found'));

    expect(await screen.findByTestId('harness-connect-error')).toHaveAttribute('data-failure-code', 'measurement_failed');
    expect(onConnected).not.toHaveBeenCalled();
    expect(screen.getByTestId('harness-connect-found')).toBeEnabled();
    expect(screen.getByTestId('harness-connect-pick')).toBeEnabled();
  });

  it('sends a folder with no recorded project to Projects, where a binding can be made', () => {
    renderStage({ projectSlug: null, runtime: runtime({}) });

    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('/projects'));
    expect(screen.queryByTestId('harness-connect-pick')).toBeNull();
    expect(screen.queryByText(koMessages.harness.noSourceNote), 'the two-folder note does not apply with none bound').toBeNull();
  });
});
