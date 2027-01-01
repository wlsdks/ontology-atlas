import { openChanges, press, type ChangesOptions } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/*
 * Merged on a folder Atlas made inside a project (`<project>/atlas`) whose project records no code
 * folder: the bound read finds no binding and the page reads the Git work tree the folder lives in.
 * The native side decides that work tree (`src-tauri/crates/git-history/src/enclosing.rs`).
 */
/** Where `site-data serve` holds the repository around the folder. */
const PROJECT = '/repository';
const VAULT = `${PROJECT}/atlas`;

type Enclosing = { root: string | null; untrackedProject: string | null };
type Call = { command: string; args: Record<string, unknown> };

async function open(enclosing: Enclosing, options: Pick<ChangesOptions, 'notes'> = {}) {
  const runtime = { answer: enclosing, unborn: false, calls: [] as Call[] };
  const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };
  await openChanges({
    ...options,
    vault: { handle: { kind: 'directory', name: 'atlas', rootPath: VAULT } as unknown as FileSystemDirectoryHandle },
    wrap: (invoke) => async (command, args) => {
      if (/^git_(change|source|enclosing|init)_|^git_briefing_|^pick_source_directory$/.test(command)) runtime.calls.push({ command, args });
      if (command.startsWith('git_change_')) return { ...empty, status: 'no-source', tags: [], unreadableNames: 0, walkStep: 0, walkLimit: 0 };
      if (command === 'git_source_briefing') {
        if (args.sourcePath !== PROJECT) return { ...empty, status: 'ungranted' };
        if (runtime.unborn) return { ...empty, status: 'no-commits' };
        const at = new Date((Number(args.startEpoch) + 3600) * 1000).toISOString();
        return {
          ...empty, status: 'measured', sourceRoot: PROJECT, snapshot: 'enclosing', head: 'a'.repeat(40), line: 'main', base: 'b'.repeat(40), tip: 'c'.repeat(40), netPaths: ['src/features/checkout/service.ts'],
          commits: [{ hash: 'c'.repeat(40), subject: 'Merge #12: fix(checkout): keep the confirmation visible', message: 'Merge #12: fix(checkout): keep the confirmation visible', committedAt: at, paths: ['src/features/checkout/service.ts'] }],
        };
      }
      if (command === 'git_enclosing_repository') return runtime.answer;
      if (command === 'git_init_project') {
        runtime.answer = { root: PROJECT, untrackedProject: null };
        runtime.unborn = true;
        return { initialized: true, reason: null, repoRoot: PROJECT, branch: 'main', changedCount: 0 };
      }
      if (command === 'git_briefing_repositories') return [];
      if (command === 'pick_source_directory') return null;
      return invoke(command, args);
    },
  });
  return runtime;
}

describe('Changes page on a folder inside a project', () => {
  it('reads the Git repository an Atlas-made folder lives in without asking for one', async () => {
    const runtime = await open({ root: PROJECT, untrackedProject: null });
    const digest = await screen.findByTestId('change-digest');
    expect(screen.queryByTestId('briefing-stage')).toBeNull();
    expect(screen.getByRole('button', { name: /Change repository$/ })).toHaveTextContent('repository');
    await waitFor(() => expect(within(digest).getAllByRole('link', { name: 'Checkout service' })[0]).toBeVisible());
    expect(runtime.calls.filter(call => call.command === 'git_enclosing_repository').map(call => call.args)).toEqual([{ vaultPath: VAULT, projectSlug: 'storefront' }]);
    expect(runtime.calls.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === PROJECT)).toBe(true);
    expect(runtime.calls.filter(call => call.command === 'pick_source_directory')).toEqual([]);
  });

  it('lands a change on the project whose code it is, though another project of the folder comes first', async () => {
    await open({ root: PROJECT, untrackedProject: null }, { notes: {
      'academy.md': '---\nkind: project\ntitle: Academy\ndomains: [domains/lessons]\n---\n',
      'domains/lessons.md': '---\nkind: domain\ntitle: Lessons\n---\n',
      'storefront.md': '---\nkind: project\ntitle: Storefront\ndomains: [domains/orders]\n---\n',
      'domains/orders.md': '---\nkind: domain\ntitle: Orders\n---\n',
      'capabilities/checkout.md': '---\nkind: capability\ntitle: Checkout\ndomain: domains/orders\npath: src/features/checkout/service.ts\n---\n',
    } });
    const story = await screen.findByTestId('change-digest-story');
    expect(story).toHaveTextContent('1 change touched code behind Checkout on the map.');
    expect(story).not.toHaveTextContent('no concept records');
  });

  it('says of code without a map that there is no concept to match its changes with, not that the map is unchanged', async () => {
    await open({ root: PROJECT, untrackedProject: null }, { notes: { 'README.md': '# Shop\n\nAn online shop.\n' } });
    const digest = await screen.findByTestId('change-digest');
    expect(digest).toHaveTextContent('There is no concept yet to match these changes with.');
    expect(digest).not.toHaveTextContent('the map is unchanged');
  });

  it('starts Git in an untracked project on a press, then waits for its first commit', async () => {
    const runtime = await open({ root: null, untrackedProject: PROJECT });
    const stage = await screen.findByTestId('briefing-stage');
    await waitFor(() => expect(stage).toHaveAttribute('data-briefing-state', 'untracked-project'));
    const start = within(stage).getByRole('button', { name: 'Start Git in repository' });
    fireEvent.focus(window);
    expect(runtime.calls.filter(call => call.command === 'git_init_project')).toEqual([]);
    press(start);
    await waitFor(() => expect(screen.getByTestId('briefing-status')).toHaveTextContent('No commits yet'));
    const waiting = screen.getByTestId('briefing-status');
    expect(within(waiting).getByRole('button')).toHaveTextContent('Refresh');
    expect(screen.getByRole('button', { name: /Change repository$/ })).toHaveTextContent('repository');
    runtime.unborn = false;
    press(within(waiting).getByRole('button', { name: 'Refresh' }));
    await screen.findByTestId('change-digest');
    expect(runtime.calls.filter(call => call.command === 'git_init_project').map(call => call.args)).toEqual([{ vaultPath: VAULT, projectSlug: 'storefront' }]);
    expect(runtime.calls.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === PROJECT)).toBe(true);
  });
});
