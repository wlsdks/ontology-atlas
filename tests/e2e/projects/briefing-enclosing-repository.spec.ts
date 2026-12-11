import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault, storefrontFiles } from '../desktop-rail-arrival-harness';

/*
 * Merged on a folder Atlas made inside a project (`<project>/atlas`) whose project records no code
 * folder: the bound read finds no binding, and the page reads the Git work tree the folder lives in,
 * which the app already grants beside the folder (`src-tauri/src/vault/grants.rs`), without asking.
 * A folder in no work tree, or a project that records a binding of its own, keeps asking.
 */
const PROJECT = '/Users/probe/storefront';
const VAULT = `${PROJECT}/atlas`;

type Call = { command: string; args: Record<string, unknown> };

async function open(page: Page, options: { repoRoot: string | null; extraFiles?: Record<string, string> }) {
  await installDesktopRailRuntime(page, {}, undefined, {
    vaultPick: VAULT,
    folders: { [VAULT]: { ...storefrontFiles(), ...options.extraFiles } },
    gitStatus: options.repoRoot ? { repoRoot: options.repoRoot } : { initialized: false, repoRoot: null, branch: null, upstream: null },
  });
  await page.addInitScript((project: string) => {
    const runtime = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __enclosingCalls: Call[];
    };
    const native = runtime.__TAURI_INTERNALS__.invoke;
    const calls: Call[] = [];
    runtime.__enclosingCalls = calls;
    const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };
    runtime.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (/^git_(change|source)_|^git_briefing_|^pick_source_directory$|^git_status$/.test(command)) calls.push({ command, args });
      // No binding is recorded for the project, so every bound read answers as the native side does.
      if (command.startsWith('git_change_')) return { ...empty, status: 'no-source', tags: [], unreadableNames: 0, walkStep: 0, walkLimit: 0 };
      if (command === 'git_source_briefing') {
        if (args.sourcePath !== project) return { ...empty, status: 'ungranted' };
        const at = new Date((Number(args.startEpoch) + 3600) * 1000).toISOString();
        return {
          ...empty, status: 'measured', sourceRoot: project, snapshot: 'enclosing', head: 'a'.repeat(40), line: 'main', base: 'b'.repeat(40), tip: 'c'.repeat(40), netPaths: ['src/features/checkout/service.ts'],
          commits: [{ hash: 'c'.repeat(40), subject: 'Merge #12: fix(checkout): keep the confirmation visible', message: 'Merge #12: fix(checkout): keep the confirmation visible', committedAt: at, paths: ['src/features/checkout/service.ts'] }],
        };
      }
      if (command === 'git_briefing_repositories') return [];
      if (command === 'pick_source_directory') return null;
      return native(command, args);
    };
  }, PROJECT);
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-changes').click();
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __enclosingCalls: Call[] }).__enclosingCalls);

test('reads the Git repository an Atlas-made folder lives in without asking for one', async ({ page }) => {
  await open(page, { repoRoot: PROJECT });
  const digest = page.getByTestId('change-digest');
  await expect(digest).toBeVisible();
  await expect(page.getByTestId('briefing-stage')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change repository', exact: true })).toHaveText('storefront');
  // The read keeps the folder's map: the changed file lands on the capability that records it.
  await expect(digest.getByRole('link', { name: '결제 승인', exact: true }).first()).toBeVisible();
  const made = await calls(page);
  expect(made.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === PROJECT)).toBe(true);
  expect(made.filter(call => call.command === 'pick_source_directory')).toEqual([]);
});

test('still asks for a repository when the folder lives in no Git work tree', async ({ page }) => {
  await open(page, { repoRoot: null });
  const stage = page.locator('[data-briefing-state="no-repository"]');
  await expect(stage).toBeVisible();
  await expect(stage.getByRole('button', { name: 'Connect a Git repository', exact: true })).toBeVisible();
  expect((await calls(page)).filter(call => call.command === 'git_source_briefing')).toEqual([]);
});

/** A binding file recording a code folder elsewhere for `projectSlug`, with no receipt, so the bound read cannot use it. */
const bindingFor = (projectSlug: string) => ({
  '.ontology-atlas/project-sources.json': JSON.stringify({ contractVersion: 1, bindings: [{ projectSlug, sourceId: 'sha256:elsewhere', rootPath: '/Users/probe/elsewhere', kind: 'git', boundAt: '2026-12-01T00:00:00Z' }] }),
});

test('keeps asking when the project records a code folder of its own that cannot be read', async ({ page }) => {
  await open(page, { repoRoot: PROJECT, extraFiles: bindingFor('storefront') });
  await expect(page.locator('[data-briefing-state="no-repository"]')).toBeVisible();
  expect((await calls(page)).filter(call => call.command === 'git_source_briefing')).toEqual([]);
});

test('reads the work tree when only another project records a code folder', async ({ page }) => {
  await open(page, { repoRoot: PROJECT, extraFiles: bindingFor('another-project') });
  await expect(page.getByTestId('change-digest')).toBeVisible();
  expect((await calls(page)).some(call => call.command === 'git_source_briefing' && call.args.sourcePath === PROJECT)).toBe(true);
});
