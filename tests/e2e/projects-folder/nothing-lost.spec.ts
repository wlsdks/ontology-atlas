import { expect, test, type Page } from '@playwright/test';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { FIVE, monitorWorld } from '../monitor-sessions-fixture';
import { inAtlas, taskOf, workRowOf } from '../work-screen-fixture';
import { installWorkStatusBridge } from '../work-status-bridge';
import { askedOfApp, DEV, fakeProjectsFolder, found, MIXED, several, type FakeFolder } from './projects-folder-fixture';

test.skip(process.env.ATLAS_PUBLIC_SEVERAL_PROJECTS !== 'on', 'run with ATLAS_PUBLIC_SEVERAL_PROJECTS=on');

/** What would end, start or change something the person has running. */
const TOUCHES = /^(terminal_(end|write|detach)|acp_(start|stop|send|cancel|kill)|started_work_(?!list|seen)|write_|create_|remove_)/;

async function pickOther(page: Page) {
  await page.getByTestId('vault-switch-chip').click();
  await page.getByTestId('vault-switch-pick-other').click();
}

/** Picks a folder three times: one closed at its list, one whose projects do not open, one with no project in it. */
async function leaveTheWindowThreeWays(page: Page, folder: FakeFolder) {
  const inWindow = page.getByTestId('projects-window');
  folder.looks = [several(MIXED)];
  await pickOther(page);
  await page.getByTestId('project-row').first().getByRole('checkbox').uncheck();
  await page.keyboard.press('Escape');
  await expect(inWindow).toHaveCount(0);

  folder.refusesChange = 'projects-all-gone';
  await pickOther(page);
  await page.getByTestId('projects-window-open').click();
  await expect(inWindow.getByRole('alert')).toBeVisible();
  await page.getByTestId('projects-window-close').click();
  await expect(inWindow).toHaveCount(0);

  folder.looks = [{ kind: 'nothing', found: found([]) }];
  await pickOther(page);
  await expect(page.getByTestId('projects-window-nothing')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inWindow).toHaveCount(0);
}

test('an agent goes on with its answer while the window is closed, fails or finds nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  const folder: FakeFolder = { picks: [{ folder: '/Users/probe/Ontology Atlas/launch' }, { folder: DEV }], looks: [{ kind: 'whole' }] };
  await fakeProjectsFolder(page, folder);
  await page.goto('/en/');
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('topology-vault-agent-toggle').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Which pages went stale?');
  await page.getByTestId('acp-chat-send').click();
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  await askedOfApp(page);

  folder.looks = [several(MIXED)];
  await pickOther(page);
  await expect(page.getByTestId('projects-window-ends-chats'), 'opening would end it, which is said before').toBeVisible();
  await page.keyboard.press('Escape');
  await leaveTheWindowThreeWays(page, folder);

  expect((await askedOfApp(page)).filter((command) => TOUCHES.test(command))).toEqual([]);
  await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
  await harness.answer(page, 'Two pages went stale while you looked around.');
  await expect(chat.getByText('Two pages went stale while you looked around.')).toBeVisible();
  await expect(page.getByTestId('vault-switch-chip')).toContainText('launch');
});

test('a task with its terminal runs on while the window is closed, fails or finds nothing', async ({ page }) => {
  const nowMs = Date.now();
  const works = inAtlas(FIVE[0]!);
  const world = monitorWorld(nowMs, [works]);
  await installDesktopRailRuntime(page);
  const folder: FakeFolder = { picks: [{ folder: DESKTOP_VAULT_ROOT }, { folder: DEV }], looks: [{ kind: 'whole' }] };
  await fakeProjectsFolder(page, folder);
  await installWorkStatusBridge(page, world.rows, world.activity, { over: true, system: 'macos', sessions: world.sessions, tasks: [taskOf(nowMs, works)] });
  await page.setViewportSize({ width: 1512, height: 900 });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('vault-switch-chip')).toBeVisible();
  const before = await page.getByTestId('vault-switch-chip').innerText();
  await askedOfApp(page);

  await leaveTheWindowThreeWays(page, folder);

  expect((await askedOfApp(page)).filter((command) => TOUCHES.test(command))).toEqual([]);
  expect(await page.getByTestId('vault-switch-chip').innerText()).toBe(before);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Work', exact: true }).click();
  await expect(workRowOf(page, works.name)).toBeVisible();
  await expect(workRowOf(page, works.name).getByTestId('work-row-continue'), 'it never stopped').toHaveCount(0);
  await workRowOf(page, works.name).getByRole('button').first().click();
  await expect(page.getByTestId('work-task')).toBeVisible();
});
