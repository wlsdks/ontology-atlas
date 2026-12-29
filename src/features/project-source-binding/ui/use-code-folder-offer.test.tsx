import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { ProjectSourceInspection } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { noteText, projectSourceProgram } from '@/tests/helpers/project-source-program';
import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { ProjectSourceRuntime } from '@/shared/lib/project-source/project-source-runtime';
import { ConnectAnotherFolder, useCodeFolderOffer } from './use-code-folder-offer';

const ROOT = '/work/shop';
const doc = { slug: 'shop', path: 'shop.md', title: 'Shop', tags: [], frontmatter: { kind: 'project', title: 'Shop' }, updatedAt: '2026-12-22', linksOut: [] } as VaultDoc;
const docs = [doc];
const node = { id: 'project:shop', kind: 'project', title: 'Shop', agentSlug: 'shop', projectIds: [], evidenceIds: ['shop'], lastApprovedAt: new Date(0), lastApprovedBy: 'test' };
const nodes = [node] as KnowledgeGraphNode[];
const ONE = ['shop'];
const handle = { name: 'shop' } as FileSystemDirectoryHandle;

const RECORD = '.ontology-atlas/project-sources.json';
const MOVED_FROM = '/work/old-shop';

/** `recorded` is a folder connected before the stage opened, and how the disk answers for it now. */
async function setup(kind: 'git' | 'folder', { picked = '/work/other', recorded }: { picked?: string; recorded?: 'gone' | 'unreadable' } = {}) {
  const files = new Map([[doc.path, noteText(doc.frontmatter)]]);
  const inspect = async (rootPath: string): Promise<ProjectSourceInspection> => ({
    rootPath: rootPath.startsWith(ROOT) ? ROOT : rootPath, sourceId: rootPath, kind, revision: 'abc', fingerprint: 'git:abc:clean', dirty: false, truncated: false, files: ['README.md'],
  });
  const disk = { gone: [] as string[], unreadable: [] as string[] };
  const program = projectSourceProgram({ files, inspect, ...disk });
  if (recorded) {
    const scope = { documents: [{ slug: 'shop', nodes: 1 }], loose: [] };
    await program.measure({ vaultPath: `${ROOT}/atlas`, projectSlug: 'shop', scope, rootPath: MOVED_FROM });
    disk[recorded].push(MOVED_FROM);
  }
  const pickRoot = vi.fn(async () => picked);
  const runtime: ProjectSourceRuntime = { pickRoot, rootPathOf: () => `${ROOT}/atlas`, ...program };
  const onConnected = vi.fn();
  const looked: boolean[] = [];
  function Stage() {
    const { offer } = useCodeFolderOffer({ vaultHandle: handle, projectSlugs: ONE, docs, nodes, onConnected, runtime });
    if (offer && looked.at(-1) !== offer.isLooking) looked.push(offer.isLooking);
    return offer ? <div>{offer.folder ? <p data-testid={offer.folder.testId}>{offer.folder.path}</p> : null}{offer.action}{offer.link}{offer.note}
      <ConnectAnotherFolder vaultHandle={handle} projectSlug="shop" docs={docs} nodes={nodes} onConnected={onConnected} runtime={runtime} className="">Connect in its place</ConnectAnotherFolder>
    </div> : null;
  }
  render(<IntlProvider locale="en" messages={en}><Stage /></IntlProvider>);
  const written = () => files.get(RECORD) ?? '';
  return { disk, looked, onConnected, pickRoot, written };
}

describe('the code folder offer', () => {
  it("offers the open folder's own repository first and connects it without a picker", async () => {
    const { onConnected, pickRoot, written } = await setup('git');
    const use = await screen.findByRole('button', { name: 'Use this folder' });
    expect(screen.getByTestId('code-folder-found')).toHaveTextContent(ROOT);
    expect(onConnected).not.toHaveBeenCalled();
    fireEvent.click(use);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(pickRoot).not.toHaveBeenCalled();
    expect(written()).toContain(ROOT);
  });

  it('records another folder picked from the second way in', async () => {
    const { onConnected, written } = await setup('git');
    fireEvent.click(await screen.findByRole('button', { name: 'Choose another folder' }));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(written()).toContain('/work/other');
  });

  it('asks for the folder by its one name when the open folder lies in no repository', async () => {
    const { looked } = await setup('folder');
    expect(await screen.findByRole('button', { name: 'Connect code folder' })).toBeVisible();
    await waitFor(() => expect(looked, 'it looks first, and only then says there is none').toEqual([true, false]));
    expect(screen.queryByTestId('code-folder-found')).toBeNull();
  });

  it('names a recorded folder that is gone, offers the repository around the map, and replaces the record only on a press', async () => {
    const { onConnected, written } = await setup('git', { recorded: 'gone' });
    const before = written();
    const use = await screen.findByRole('button', { name: 'Use this folder' });
    expect(screen.getByTestId('code-folder-found')).toHaveTextContent(ROOT);
    expect(screen.getByTestId('code-folder-unread')).toHaveTextContent(`no longer at ${MOVED_FROM}, or its drive is not connected`);
    expect(screen.getByRole('button', { name: 'Choose another folder' })).toBeEnabled();
    expect(written()).toBe(before);
    fireEvent.click(use);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(written()).not.toContain(MOVED_FROM);
    expect(JSON.parse(written()).bindings).toHaveLength(1);
  });

  it('finds the old connection again when its folder is back on return to the window', async () => {
    const { disk, onConnected, written } = await setup('git', { recorded: 'gone' });
    const before = written();
    await screen.findByTestId('code-folder-unread');
    disk.gone.length = 0;
    fireEvent.focus(window);
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('code-folder-unread')).toBeNull();
    expect(written()).toBe(before);
  });

  it('leaves a way to choose a folder where the recorded one is there and may not be read', async () => {
    const { onConnected, written } = await setup('git', { recorded: 'unreadable' });
    expect(await screen.findByTestId('code-folder-unread')).toHaveTextContent(`cannot read the connected code folder at ${MOVED_FROM}`);
    expect(onConnected).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose another folder' }));
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(written()).toContain('/work/other');
  });

  it('connects a folder in place of the recorded one, and says when it could not', async () => {
    const { onConnected, pickRoot, written } = await setup('git', { recorded: 'unreadable' });
    const press = await screen.findByRole('button', { name: 'Connect in its place' });
    pickRoot.mockRejectedValueOnce(new Error('no picker'));
    fireEvent.click(press);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not connect.');
    expect(written()).toContain(MOVED_FROM);
    fireEvent.click(press);
    await waitFor(() => expect(onConnected).toHaveBeenCalled());
    expect(written()).toContain('/work/other');
    expect(written()).not.toContain(MOVED_FROM);
  });

  /** Two projects, of which the documents of those in `withCode` name code. */
  async function severalProjects(withCode: string[], repository: 'git' | 'folder' = 'git') {
    const project = (slug: string, ko: string) => ({ ...doc, slug, path: `${slug}.md`, title: slug, frontmatter: { kind: 'project', slug, title: slug, display_ko: ko } }) as VaultDoc;
    const element = (slug: string) => ({ ...doc, slug: `elements/${slug}`, path: `elements/${slug}.md`, title: slug, frontmatter: { kind: 'element', title: slug, ...(withCode.includes(slug) ? { path: 'README.md' } : {}) } }) as VaultDoc;
    const docs = [project('academy', '온라인 강의'), project('storefront', '온라인 쇼핑몰'), element('academy'), element('storefront')];
    const nodes = docs.map((one) => ({ ...node, id: `${one.frontmatter.kind}:${one.title}`, kind: one.frontmatter.kind, title: one.title, agentSlug: one.slug, projectIds: one.frontmatter.kind === 'element' ? [one.title] : [], evidenceIds: [one.slug] })) as KnowledgeGraphNode[];
    const files = new Map(docs.map((one) => [one.path, noteText(one.frontmatter)]));
    const program = projectSourceProgram({ files, inspect: async (rootPath) => ({
      rootPath: rootPath.startsWith(ROOT) ? ROOT : rootPath, sourceId: rootPath, kind: repository, revision: 'abc', fingerprint: 'git:abc:clean', dirty: false, truncated: false, files: ['README.md'],
    }) });
    const pickRoot = vi.fn(async () => '/work/other');
    const onConnected = vi.fn();
    const runtime: ProjectSourceRuntime = { pickRoot, rootPathOf: () => `${ROOT}/atlas`, ...program };
    const slugs = ['academy', 'storefront'];
    function Stage() {
      const { offer } = useCodeFolderOffer({ vaultHandle: handle, projectSlugs: slugs, docs, nodes, onConnected, runtime });
      return offer ? <div>{offer.folder ? <p data-testid={offer.folder.testId}>{offer.folder.path}</p> : null}{offer.action}{offer.link}</div> : null;
    }
    render(<IntlProvider locale="ko" messages={ko}><Stage /></IntlProvider>);
    const bound = () => JSON.parse(files.get(RECORD) ?? '{"bindings":[]}').bindings.map((one: { projectSlug: string; rootPath: string }) => [one.projectSlug, one.rootPath]);
    /** The names stand from the first frame, and answer once the repository was looked for. */
    const press = async (name: string) => {
      const button = await screen.findByRole('button', { name });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
    };
    return { bound, onConnected, press };
  }

  it('names and connects the project whose documents name code, never the first by name', async () => {
    const { bound, onConnected, press } = await severalProjects(['storefront']);
    await press('온라인 쇼핑몰에 연결');
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(bound()).toEqual([['storefront', ROOT]]);
  });

  it.each([['both', ['academy', 'storefront']], ['none', []]])('asks in one press whose code it is when %s could own it', async (_, withCode) => {
    const { bound, onConnected, press } = await severalProjects(withCode);
    await press('온라인 쇼핑몰');
    expect(screen.getByRole('group', { name: '어느 프로젝트의 코드인가요?' })).toBeVisible();
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(bound()).toEqual([['storefront', ROOT]]);
  });

  it('keeps asking about another folder picked first', async () => {
    const { bound, onConnected, press } = await severalProjects([]);
    await press('다른 폴더 고르기');
    await waitFor(() => expect(screen.getByTestId('code-folder-found')).toHaveTextContent('/work/other'));
    expect(bound()).toEqual([]);
    await press('온라인 강의');
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(bound()).toEqual([['academy', '/work/other']]);
  });

  it('opens the picker for the project pressed when the ontology lies in no repository', async () => {
    const { bound, onConnected, press } = await severalProjects([], 'folder');
    expect(await screen.findByRole('group', { name: '어느 프로젝트의 코드 폴더를 연결할까요?' })).toBeVisible();
    await press('온라인 쇼핑몰');
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(bound()).toEqual([['storefront', '/work/other']]);
  });
});
