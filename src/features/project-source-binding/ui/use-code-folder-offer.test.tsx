import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { ProjectSourceInspection } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { noteText, projectSourceProgram } from '@/tests/helpers/project-source-program';
import en from '../../../../messages/en.json';
import type { ProjectSourceRuntime } from '../model/use-project-source-model';
import { useCodeFolderOffer } from './use-code-folder-offer';

const ROOT = '/work/shop';
const doc = { slug: 'shop', path: 'shop.md', title: 'Shop', tags: [], frontmatter: { kind: 'project', title: 'Shop' }, updatedAt: '2026-12-22', linksOut: [] } as VaultDoc;
const docs = [doc];
const nodes = [{ id: 'project:shop', kind: 'project', title: 'Shop', agentSlug: 'shop', projectIds: [], evidenceIds: ['shop'], lastApprovedAt: new Date(0), lastApprovedBy: 'test' }] as KnowledgeGraphNode[];
const handle = { name: 'shop' } as FileSystemDirectoryHandle;

function setup(kind: 'git' | 'folder', picked = '/work/other') {
  const files = new Map([[doc.path, noteText(doc.frontmatter)]]);
  const inspect = async (rootPath: string): Promise<ProjectSourceInspection> => ({
    rootPath: rootPath.startsWith(ROOT) ? ROOT : rootPath, sourceId: rootPath, kind, revision: 'abc', fingerprint: 'git:abc:clean', dirty: false, truncated: false, files: ['README.md'],
  });
  const program = projectSourceProgram({ files, inspect });
  const pickRoot = vi.fn(async () => picked);
  const runtime: ProjectSourceRuntime = { pickRoot, rootPathOf: () => `${ROOT}/atlas`, ...program };
  const onConnected = vi.fn();
  function Stage() {
    const { offer } = useCodeFolderOffer({ vaultHandle: handle, projectSlug: 'shop', docs, nodes, onConnected, runtime });
    return offer ? <div>{offer.folder ? <p data-testid={offer.folder.testId}>{offer.folder.path}</p> : null}{offer.action}{offer.link}{offer.note}</div> : null;
  }
  render(<IntlProvider locale="en" messages={en}><Stage /></IntlProvider>);
  const written = () => files.get('.ontology-atlas/project-sources.json') ?? '';
  return { onConnected, pickRoot, written };
}

describe('the code folder offer', () => {
  it("offers the open folder's own repository first and connects it without a picker", async () => {
    const { onConnected, pickRoot, written } = setup('git');
    const use = await screen.findByRole('button', { name: 'Use this folder' });
    expect(screen.getByTestId('code-folder-found')).toHaveTextContent(ROOT);
    expect(onConnected).not.toHaveBeenCalled();
    fireEvent.click(use);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(pickRoot).not.toHaveBeenCalled();
    expect(written()).toContain(ROOT);
  });

  it('records another folder picked from the second way in', async () => {
    const { onConnected, written } = setup('git');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose another folder' }));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(written()).toContain('/work/other');
  });

  it('asks for the folder by its one name when the open folder lies in no repository', async () => {
    setup('folder');
    expect(await screen.findByRole('button', { name: 'Connect code folder' })).toBeVisible();
    expect(screen.queryByTestId('code-folder-found')).toBeNull();
  });
});
