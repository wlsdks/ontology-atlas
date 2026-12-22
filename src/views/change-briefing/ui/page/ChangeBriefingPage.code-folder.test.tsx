import { openChanges, press } from '@/tests/helpers/change-briefing-page-harness';
import { noteText, projectSourceProgram } from '@/tests/helpers/project-source-program';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ProjectSourceQuestion } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';

/*
 * Merged reads the project's one recorded code folder, the record the map and Harness write, and
 * writes the same record when none is there.
 */
const REPOSITORY = '/Users/probe/shop';
const PROJECT = { kind: 'project', uid: '11111111-1111-4111-8111-111111111111', title: 'Storefront', slug: 'storefront' };
const NOTE = 'docs/ontology/shop.md';
const RECORD = '.ontology-atlas/project-sources.json';

/** `moved` is the folder recorded before the project was moved to `REPOSITORY`. */
async function open(connected: boolean, moved?: string) {
  const files = new Map([[NOTE, noteText(PROJECT)]]);
  const program = projectSourceProgram({
    files,
    inspect: async () => ({ rootPath: REPOSITORY, sourceId: 'shop', kind: 'git', revision: 'abc', fingerprint: 'git:abc:clean', dirty: false, truncated: false, files: [] }),
    gone: moved ? [moved] : [],
  });
  if (moved) files.set(RECORD, JSON.stringify({ contractVersion: 1, bindings: [{ projectSlug: 'storefront', sourceId: 'old', rootPath: moved, kind: 'git', boundAt: '2026-12-01T00:00:00.000Z' }] }));
  const asked: string[] = [];
  const runtime = { connected };
  const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };
  await openChanges({
    notes: { [NOTE]: files.get(NOTE)! },
    wrap: (invoke) => async (command, args) => {
      if (command === 'git_change_briefing') {
        asked.push(String(args.projectSlug));
        const bound = runtime.connected || (files.get(RECORD) ?? '').includes(REPOSITORY);
        return bound && args.projectSlug === 'storefront' ? { ...empty, status: 'no-commits', sourceRoot: REPOSITORY } : { ...empty, status: 'no-source' };
      }
      if (command === 'git_enclosing_repository') return { root: null, untrackedProject: null };
      if (command === 'read_project_source') return program.read(args as unknown as ProjectSourceQuestion);
      if (command === 'propose_project_source') return program.propose(args as unknown as ProjectSourceQuestion);
      if (command === 'measure_project_source') return program.measure(args as unknown as ProjectSourceQuestion & { rootPath: string | null });
      return invoke(command, args);
    },
  });
  return { asked, files };
}

describe('Merged and the connected code folder', () => {
  it('reads the folder connected under the name the map gives the project, not its document path', async () => {
    const { asked } = await open(true);
    await waitFor(() => expect(screen.getByTestId('briefing-status')).toHaveTextContent('No commits yet'));
    expect(new Set(asked)).toEqual(new Set(['storefront']));
    expect(screen.queryByTestId('briefing-stage')).toBeNull();
  });

  it("offers the open folder's own repository and records it for every screen", async () => {
    const { files } = await open(false);
    const stage = await screen.findByTestId('briefing-stage');
    const use = await within(stage).findByRole('button', { name: 'Use this folder' });
    expect(within(stage).getByTestId('code-folder-found')).toHaveTextContent(REPOSITORY);
    expect(within(stage).getByRole('button', { name: 'Choose another folder' })).toBeVisible();
    press(use);
    await waitFor(() => expect(screen.getByTestId('briefing-status')).toHaveTextContent('No commits yet'));
    expect(files.get(RECORD)).toContain(REPOSITORY);
  });

  it('replaces a record whose folder was moved, for every screen and not for this page alone', async () => {
    const moved = '/Users/probe/todo-shop';
    const { files } = await open(false, moved);
    const stage = await screen.findByTestId('briefing-stage');
    const use = await within(stage).findByRole('button', { name: 'Use this folder' });
    expect(within(stage).getByTestId('code-folder-unread')).toHaveTextContent(moved);
    expect(files.get(RECORD)).toContain(moved);
    press(use);
    await waitFor(() => expect(screen.getByTestId('briefing-status')).toHaveTextContent('No commits yet'));
    expect(files.get(RECORD)).not.toContain(moved);
    expect(files.get(RECORD)).toContain(REPOSITORY);
  });
});
