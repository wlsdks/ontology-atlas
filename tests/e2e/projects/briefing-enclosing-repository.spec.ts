import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault, storefrontFiles } from '../desktop-rail-arrival-harness';

/*
 * Merged on a folder Atlas made inside a project (`<project>/atlas`) whose project records no code
 * folder: the bound read finds no binding, and the page reads the Git work tree the folder lives in,
 * which the app already grants beside the folder (`src-tauri/src/vault/grants.rs`), without asking.
 * The native side decides that work tree (`src-tauri/src/git/enclosing.rs`, whose tests hold the
 * rule). A project Git does not track yet gets the command to start it, and is asked again when the
 * person comes back from the terminal.
 */
const PROJECT = '/Users/probe/storefront';
const VAULT = `${PROJECT}/atlas`;

type Call = { command: string; args: Record<string, unknown> };
type Enclosing = { root: string | null; untrackedProject: string | null };

async function open(page: Page, options: { enclosing: Enclosing }) {
  await installDesktopRailRuntime(page, {}, undefined, {
    vaultPick: VAULT,
    folders: { [VAULT]: storefrontFiles() },
  });
  await page.addInitScript(({ project, enclosing }: { project: string; enclosing: Enclosing }) => {
    const runtime = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __enclosingCalls: Call[];
      __enclosingAnswer: Enclosing;
    };
    runtime.__enclosingAnswer = enclosing;
    const native = runtime.__TAURI_INTERNALS__.invoke;
    const calls: Call[] = [];
    runtime.__enclosingCalls = calls;
    const empty = { sourceRoot: '', snapshot: '', head: '', line: null, base: null, tip: null, commits: [], netPaths: null, limit: 2000, partialReasons: [] };
    runtime.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (/^git_(change|source|enclosing)_|^git_briefing_|^pick_source_directory$/.test(command)) calls.push({ command, args });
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
      if (command === 'git_enclosing_repository') return runtime.__enclosingAnswer;
      if (command === 'git_briefing_repositories') return [];
      if (command === 'pick_source_directory') return null;
      return native(command, args);
    };
  }, { project: PROJECT, enclosing: options.enclosing });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-changes').click();
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __enclosingCalls: Call[] }).__enclosingCalls);

test('reads the Git repository an Atlas-made folder lives in without asking for one', async ({ page }) => {
  await open(page, { enclosing: { root: PROJECT, untrackedProject: null } });
  const digest = page.getByTestId('change-digest');
  await expect(digest).toBeVisible();
  await expect(page.getByTestId('briefing-stage')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change repository', exact: true })).toHaveText('storefront');
  // The read keeps the folder's map: the changed file lands on the capability that records it.
  await expect(digest.getByRole('link', { name: '결제 승인', exact: true }).first()).toBeVisible();
  const made = await calls(page);
  expect(made.filter(call => call.command === 'git_enclosing_repository').map(call => call.args)).toEqual([{ vaultPath: VAULT, projectSlug: 'storefront' }]);
  expect(made.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === PROJECT)).toBe(true);
  expect(made.filter(call => call.command === 'pick_source_directory')).toEqual([]);
});

test('names the command that starts Git in an untracked project and reads it once the person is back', async ({ page }) => {
  await open(page, { enclosing: { root: null, untrackedProject: PROJECT } });
  const stage = page.locator('[data-briefing-state="untracked-project"]');
  await expect(stage).toBeVisible();
  await expect(stage.getByTestId('briefing-git-init')).toContainText(`git -C "${PROJECT}" init`);
  expect((await calls(page)).filter(call => call.command === 'git_source_briefing')).toEqual([]);
  // The person ran it in a terminal; returning to the window asks again.
  await page.evaluate((project) => {
    (window as unknown as { __enclosingAnswer: Enclosing }).__enclosingAnswer = { root: project, untrackedProject: null };
    window.dispatchEvent(new Event('focus'));
  }, PROJECT);
  await expect(page.getByTestId('change-digest')).toBeVisible();
  expect((await calls(page)).filter(call => call.command === 'git_enclosing_repository')).toHaveLength(2);
});
