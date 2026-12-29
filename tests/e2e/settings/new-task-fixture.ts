import { expect, type Page } from '@playwright/test';

import type { ChosenPlace, ChosenStart, NewTaskChoices, NewTaskSetting, NewTaskSettingKeepInput, SettingName } from '@/shared/contract/new-tasks';
import type { Opened } from '@/shared/contract/projects-folder';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { fakeOperations } from '../fake-operations';
import { monitorWorld } from '../monitor-sessions-fixture';
import { DEV, fakeProjectsFolder } from '../projects-folder/projects-folder-fixture';
import { installWorkStatusBridge } from '../work-status-bridge';

export const SHOP = `${DEV}/shop`;
export const BLOG = `${DEV}/blog`;

/** What the stand-in for Rust keeps for one project. */
export interface KeptHere {
  startingPoint?: string;
  prefix?: string;
  place?: string;
}

export interface NewTaskWorld {
  kept?: Record<string, KeptHere>;
  /** Kept values whose branch or folder is not there. */
  gone?: ('starting-point' | 'place')[];
  file?: NewTaskChoices['file'];
  /** Kept values that cannot be read, in every project. */
  unreadable?: SettingName[];
  refusesToSave?: boolean;
  /** What the system's own panel answers; `null` is a panel that was cancelled. */
  picks?: (string | null)[];
}

const project = (path: string) => ({ name: path.split('/').at(-1)!, path, above: '', isGone: false });

interface Told {
  kept: Record<string, KeptHere>;
  sent: NewTaskSetting[];
  /** How often it was asked which projects hold a value. */
  holderAsks: number;
}
const toldOn = new WeakMap<Page, Told>();

const reference = (name: string) => ({ reference: name.startsWith('origin/') ? `refs/remotes/${name}` : `refs/heads/${name}`, name, isRemote: name.startsWith('origin/') });
const nameOf = (full: string) => full.replace(/^refs\/(heads|remotes)\//, '');
const beside = (path: string) => `${path}-worktrees`;

/** Answers what new tasks start with, in place of Rust, and keeps what is pressed until the test ends. */
async function fakeNewTasks(page: Page, world: NewTaskWorld): Promise<void> {
  const told: Told = { kept: structuredClone(world.kept ?? {}), sent: [], holderAsks: 0 };
  toldOn.set(page, told);
  let file = world.file ?? 'read';
  let unreadable = [...(world.unreadable ?? [])];
  const picks = [...(world.picks ?? [])];
  const picked = new Map<string, string>();
  const before = new Map<string, KeptHere>();
  let offered: NewTaskSettingKeepInput | null = null;
  const of = (path: string): KeptHere => (file === 'read' ? (told.kept[path] ?? {}) : {});
  const isGone = (what: 'starting-point' | 'place') => world.gone?.includes(what) === true;

  const change = (path: string, setting: NewTaskSetting): KeptHere => {
    if (setting.kind === 'undo') return before.get(setting.id)!;
    const own = { ...told.kept[path] };
    unreadable = unreadable.filter((value) => value !== setting.kind);
    if (setting.kind === 'prefix') own.prefix = setting.to || undefined;
    if (setting.kind === 'starting-point') own.startingPoint = setting.to.kind === 'automatic' ? undefined : nameOf(setting.to.reference);
    if (setting.kind === 'place') own.place = setting.to.kind === 'beside' ? undefined : picked.get(setting.to.id);
    return own;
  };
  await fakeOperations(page, {
    new_task_settings_projects: ({ repositoryPaths }) => {
      told.holderAsks += 1;
      return { repositoryPaths: file === 'read' ? repositoryPaths.filter((path) => Object.values(told.kept[path] ?? {}).some((value) => value !== undefined)) : [] };
    },
    new_task_settings_start_over: {
      offer: () => ({ shown: null }),
      press: () => {
        if (world.refusesToSave) return [{ kind: 'not-done', failure: { code: 'new-task-settings-start-over-not-saved', class: 'outside', retry: { kind: 'never' } } }];
        const isSetAside = file === 'damaged';
        file = 'read';
        if (isSetAside) told.kept = {};
        return [{ kind: 'done', did: { isSetAside } }];
      },
    },
    new_task_setting_keep: {
      offer: (input) => {
        offered = input;
        return { shown: null };
      },
      press: () => {
        const { repositoryPath: path, setting } = offered!;
        told.sent.push(setting);
        if (world.refusesToSave) return [{ kind: 'not-done', failure: { code: 'new-task-setting-not-saved', class: 'outside', retry: { kind: 'never' } } }];
        const undo = `undo-${before.size}`;
        const was = told.kept[path] ?? {};
        told.kept[path] = change(path, setting);
        before.set(undo, was);
        return [{ kind: 'done', did: { undo } }];
      },
    },
  });

  const preview = (input: { repositoryPath: string; message: string; branch: string | null; startsFrom?: ChosenStart; place?: ChosenPlace }) => {
    const { repositoryPath: path, startsFrom: start, place } = input;
    const own = of(path);
    if (!place && own.place && isGone('place')) return { is: 'refused', why: { is: 'placeUnusable', folder: own.place, inside: null } };
    const words = input.message.trim().replace(/[.?!]/g, '').toLowerCase().split(/\s+/).join('-');
    const branch = input.branch ?? `${own.prefix ?? ''}${words || 'work-1'}`;
    const folder = place ? (place.kind === 'beside' ? beside(path) : picked.get(place.id)!) : (own.place ?? beside(path));
    const isBaseGone = !start && own.startingPoint !== undefined && isGone('starting-point');
    const name = start ? (start.kind === 'automatic' ? 'origin/main' : nameOf(start.reference)) : isBaseGone ? 'origin/main' : (own.startingPoint ?? 'origin/main');
    return {
      is: 'would', branch, folder: `${folder}/${branch.replaceAll('/', '-')}`, makes: 'branchAndWorktree', uncommitted: null, leftOut: 'ignoredFiles', settingsFile: file, unreadable,
      baseGone: isBaseGone ? { branch: own.startingPoint, base: 'origin/main' } : null,
      problem: /\s|\.\.|~/.test(branch) ? { is: 'nameInvalid' } : null,
      reportRequest: words === '' ? null : 'When the work is over, end your last message with these four headings.',
      agentMissing: false,
      from: { name, isRemote: name.startsWith('origin/'), commit: 'a'.repeat(40), committedAt: Date.now() - 3_600_000, fetchedAt: Date.now() - 60_000 },
    };
  };
  const answers = {
    started_work_preview: preview,
    new_task_settings: ({ repositoryPath: path }: { repositoryPath: string }) => {
      const own = of(path);
      const settings: NewTaskChoices = {
        file,
        unreadable,
        startingPoint: {
          kept: own.startingPoint ? { branch: reference(own.startingPoint), isThere: !isGone('starting-point') } : null,
          automatic: 'origin/main',
          branches: ['origin/main', 'develop', 'release/2.18'].map(reference),
        },
        prefix: own.prefix ?? null,
        place: { kept: own.place ? { folder: own.place, stands: isGone('place') ? 'gone' : 'usable' } : null, beside: beside(path) },
      };
      return { kind: 'read', settings };
    },
    new_task_settings_show_file: () => true,
    new_task_place_pick: () => {
      const folder = picks.shift() ?? null;
      if (folder === null) return null;
      picked.set(`picked-${folder}`, folder);
      return { is: 'done', value: { id: `picked-${folder}`, folder } };
    },
  };
  await page.exposeFunction('__newTaskAnswer', (command: keyof typeof answers, input: never) => answers[command](input));
  await page.addInitScript((names) => {
    type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __newTaskAnswer: Invoke };
    // Work's own stand-in answers a preview and the settings too. This one goes over it: after every script of the test, before the app's.
    document.addEventListener('readystatechange', () => {
      const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
      shell.__TAURI_INTERNALS__.invoke = (command, input = {}, options) => (names.includes(command) ? shell.__newTaskAnswer(command, input) : below(command, input, options));
    }, { once: true });
  }, Object.keys(answers));
}

/** What the stand-in keeps now, and every press it was sent. */
export const newTasksKept = (page: Page): Told => structuredClone(toldOn.get(page)!);

/** Opens the app over three projects, `shop` among them, with Work on screen and the box for a new task open. */
export async function openNewTask(page: Page, world: NewTaskWorld = {}, { locale = 'en', width = 1512, height = 945, isWithProjects = true, project: chosen = SHOP } = {}): Promise<void> {
  const nowMs = Date.now();
  const board = monitorWorld(nowMs, []);
  const opened: Opened = { folder: DEV, projects: [chosen, DESKTOP_VAULT_ROOT, BLOG].map(project), moved: [], new: [], isLooking: false, isKept: true };
  await installDesktopRailRuntime(page);
  if (isWithProjects) await fakeProjectsFolder(page, { picks: [{ folder: DESKTOP_VAULT_ROOT }], looks: [{ kind: 'whole' }], closed: opened });
  await installWorkStatusBridge(page, board.rows, board.activity, { over: true, system: 'macos' });
  await fakeNewTasks(page, world);
  await page.setViewportSize({ width, height });
  await page.goto(isWithProjects ? `/${locale}/?guides=off` : `/${locale}/work-status/?guides=off`);
  if (!isWithProjects) return;
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('app-nav-rail').locator('a[href*="/work-status"]').click();
  await page.getByTestId('work-new').click();
  const name = chosen.split('/').at(-1)!;
  const choice = page.getByTestId('work-box-project');
  await choice.click();
  await page.getByRole('option', { name }).click();
  await expect(choice).toContainText(name);
}

/** The window for a new worktree closes first: it lets no press past it, and keeps what was typed. */
export async function openNewTaskSettings(page: Page): Promise<void> {
  const box = page.getByTestId('new-worktree');
  if (await box.isVisible()) await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await page.getByTestId('app-settings-trigger').locator('visible=true').first().click();
  await page.getByTestId('app-settings-nav-newTask').click();
}
