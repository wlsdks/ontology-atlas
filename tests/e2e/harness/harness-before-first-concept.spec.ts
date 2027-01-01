import { expect, test, type Page } from '@playwright/test';

import { askAgentFileScan } from '../../../scripts/design/look/agent-file-scan-program.mjs';
import { chooseDesktopFolder, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

/** A project opened with no agent on the computer and no concept on its map. */

const PROJECT = '/Users/probe/shop';
const MAP = `${PROJECT}/atlas`;

type Runtime = { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>, ...rest: unknown[]): Promise<unknown> } };

/** `project` is what the folder around the map holds, `null` where only the map was opened. */
async function openMapOf(page: Page, project: Record<string, string> | null) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: { [MAP]: { 'README.md': '# Shop map\n' }, ...(project ? { [PROJECT]: project } : {}) },
  });
  await page.exposeFunction('__scanOpenedProject', () => askAgentFileScan({ files: project ?? {}, refused: {}, excludedFolder: 'atlas' }));
  await page.addInitScript((openedProject) => {
    const runtime = (window as unknown as Runtime).__TAURI_INTERNALS__;
    const inner = runtime.invoke.bind(runtime);
    runtime.invoke = async (command, args, ...rest) => {
      if (command === 'read_picked_folder') return { ...(await inner(command, args, ...rest) as object), projectRoot: openedProject };
      if (command !== 'scan_agent_files') return inner(command, args, ...rest);
      if (args?.projectSlug !== null || openedProject === null) throw 'harness-no-opened-project';
      const answer = await (window as unknown as { __scanOpenedProject(): Promise<{ ok: { scan: unknown } }> }).__scanOpenedProject();
      return answer.ok.scan;
    };
  }, project === null ? null : PROJECT);
  await page.goto('/en/?guides=off');
  await chooseDesktopFolder(page, MAP);
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('map-start')).toHaveAttribute('data-stage', 'no-agent', { timeout: 30_000 });
}

const GUIDE = { 'AGENTS.md': '# Shop\n\nRun the tests before a commit.\n' };
const HOOK = {
  '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '.claude/hooks/guard.sh' }] }] } }),
  '.claude/hooks/guard.sh': '#!/bin/sh\nexit 0\n',
};

test('the empty Map leads to what agents would read in the project, and nothing asks to be connected', async ({ page }) => {
  await openMapOf(page, { ...GUIDE, ...HOOK, 'src/pay.ts': 'export const pay = 1;\n' });
  await page.getByTestId('map-start-open-harness').click();
  const start = page.getByTestId('harness-start');
  await expect(start.locator('[data-start-row="context"]')).toContainText('AGENTS.md');
  await expect(start.locator('[data-start-row="improve"]'), 'what a map adds is named, not left out').toBeVisible();
  await expect(page.getByTestId('harness-start-build-map')).toBeInViewport();
  await expect(page.getByTestId('harness-unread-stage')).toHaveCount(0);
  await expect(page.locator('#harness-tab-improve'), 'sessions are read only for a connected repository').toHaveCount(0);

  await page.getByTestId('harness-start-open-guardrails').click();
  await expect(page.locator('[data-harness-section="guardrails"]')).toContainText('guard.sh');
  await page.goBack();
  await expect(start, 'Back returns to where the press was').toBeVisible();

  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('map-start-open-harness')).toBeVisible();
});

test('a project with no agent file says so', async ({ page }) => {
  await openMapOf(page, { 'src/pay.ts': 'export const pay = 1;\n' });
  await page.getByTestId('map-start-open-harness').click();
  await page.getByTestId('harness-start-open-context').click();
  await expect(page.getByTestId('harness-scroll')).toContainText('No agent files');
  await expect(page.getByTestId('harness-unread-stage')).toHaveCount(0);
});

test('a map opened alone keeps the way to a project', async ({ page }) => {
  await openMapOf(page, null);
  await expect(page.getByTestId('map-start-harness'), 'Harness could read nothing there').toHaveCount(0);
  await page.getByTestId('app-nav-rail-item-architecture').click();
  await expect(page.getByTestId('harness-unread-stage')).toHaveAttribute('data-harness-unread', 'no-source');
});
