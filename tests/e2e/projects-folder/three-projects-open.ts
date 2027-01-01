import { expect, type Page } from '@playwright/test';

import type { Opened } from '@/shared/contract/projects-folder';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { FIVE, monitorWorld } from '../monitor-sessions-fixture';
import { inAtlas, taskOf } from '../work-screen-fixture';
import { installWorkStatusBridge } from '../work-status-bridge';
import { DEV, fakeProjectsFolder, type FakeFolder } from './projects-folder-fixture';

export const project = (path: string) => ({ name: path.split('/').at(-1)!, path, above: '', isGone: false });
/** The folder in front, and two beside it. */
export const THREE: Opened = { folder: DEV, projects: [DESKTOP_VAULT_ROOT, `${DEV}/shop-web`, `${DEV}/blog`].map(project), moved: [], new: [], isLooking: false, isKept: true };
export const toWork = (page: Page) => page.getByTestId('app-nav-rail').getByRole('link', { name: 'Work', exact: true }).click();

/** Three projects are open, a task works in each of the last two, and what a start was asked with is kept. */
export async function threeOpen(page: Page, more: Partial<FakeFolder> = {}, { rows, ...work }: Partial<NonNullable<Parameters<typeof installWorkStatusBridge>[3]>> & { rows?: Parameters<typeof installWorkStatusBridge>[1] } = {}) {
  const nowMs = Date.now();
  const [web, blog] = [inAtlas(FIVE[0]!), inAtlas(FIVE[1]!)];
  const world = monitorWorld(nowMs, []);
  await installDesktopRailRuntime(page);
  await fakeProjectsFolder(page, { picks: [{ folder: DESKTOP_VAULT_ROOT }], looks: [{ kind: 'whole' }], closed: THREE, ...more });
  await installWorkStatusBridge(page, rows ?? world.rows, world.activity, {
    over: true,
    system: 'macos',
    tasks: [taskOf(nowMs, web, { repository: `${DEV}/shop-web` }), taskOf(nowMs, blog, { repository: `${DEV}/blog` })],
    ...work,
  });
  await page.addInitScript(() => {
    type Invoke = (command: string, input?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __starts: unknown[] };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__starts = [];
    shell.__TAURI_INTERNALS__.invoke = async (command, input, options) => {
      if (command !== 'started_work_start') return below(command, input, options);
      shell.__starts.push(input?.repositoryPath);
      return { is: 'refused', why: { is: 'notSaved' }, left: { folder: null, branch: null } };
    };
  });
  await page.setViewportSize({ width: 1512, height: 900 });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('all-projects-crumb')).toBeVisible();
  return { web, blog };
}
