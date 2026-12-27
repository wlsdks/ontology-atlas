import { expect, type Page } from '@playwright/test';

import type { NewTaskChoices, NewTaskSetting } from '@/shared/contract/new-tasks';
import type { Opened } from '@/shared/contract/projects-folder';

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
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
  unreadable?: ('starting-point' | 'prefix' | 'place')[];
  refusesToSave?: boolean;
  /** What the system's own panel answers; `null` is a panel that was cancelled. */
  picks?: (string | null)[];
}

const project = (path: string) => ({ name: path.split('/').at(-1)!, path, above: '', isGone: false });

/** Answers what new tasks start with, in place of Rust, and keeps what is pressed until the page is left. */
async function fakeNewTasks(page: Page, world: NewTaskWorld): Promise<void> {
  await page.addInitScript((given: NewTaskWorld) => {
    type Invoke = (command: string, input?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    type Kept = { startingPoint?: string; prefix?: string; place?: string };
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __newTasks: unknown };
    const kept: Record<string, Kept> = structuredClone(given.kept ?? {});
    const state = { kept, file: given.file ?? 'read', sent: [] as unknown[], reads: 0, holderAsks: 0, unreadable: [...(given.unreadable ?? [])], refusesToSave: given.refusesToSave ?? false };
    shell.__newTasks = state;
    const picks = [...(given.picks ?? [])];
    const picked = new Map<string, string>();
    const before = new Map<string, [string, Kept]>();
    const offers = new Map<string, { repositoryPath: string; setting: NewTaskSetting }>();
    const reference = (name: string) => ({ reference: name.startsWith('origin/') ? `refs/remotes/${name}` : `refs/heads/${name}`, name, isRemote: name.startsWith('origin/') });
    const nameOf = (full: string) => full.replace(/^refs\/(heads|remotes)\//, '');
    const of = (path: string): Kept => (state.file === 'read' ? (state.kept[path] ?? {}) : {});
    const isGone = (what: 'starting-point' | 'place') => given.gone?.includes(what) === true;
    const beside = (path: string) => `${path}-worktrees`;
    const settings = (path: string) => {
      state.reads += 1;
      const own = of(path);
      return {
        kind: 'read',
        settings: {
          file: state.file,
          unreadable: state.unreadable,
          startingPoint: {
            kept: own.startingPoint ? { branch: reference(own.startingPoint), isThere: !isGone('starting-point') } : null,
            automatic: 'origin/main',
            branches: ['origin/main', 'develop', 'release/2.18'].map(reference),
          },
          prefix: own.prefix ?? null,
          place: { kept: own.place ? { folder: own.place, stands: isGone('place') ? 'gone' : 'usable' } : null, beside: beside(path) },
        },
      };
    };
    const change = (path: string, setting: NewTaskSetting) => {
      const own: Kept = { ...state.kept[path] };
      if (setting.kind === 'undo') return before.get(setting.id)![1];
      state.unreadable = state.unreadable.filter((value) => value !== setting.kind);
      if (setting.kind === 'prefix') own.prefix = setting.to || undefined;
      if (setting.kind === 'starting-point') own.startingPoint = setting.to.kind === 'automatic' ? undefined : nameOf(setting.to.reference);
      if (setting.kind === 'place') own.place = setting.to.kind === 'beside' ? undefined : picked.get(setting.to.id);
      return own;
    };
    const refusal = (code: string) => ({ code, class: 'outside', retry: { kind: 'never' } });
    const keep = (input: Record<string, unknown>) => {
      if (input.ask === 'offer') {
        if (state.file !== 'read') throw refusal('new-task-setting-file-unread');
        const id = `offer-${offers.size}`;
        offers.set(id, input.input as { repositoryPath: string; setting: NewTaskSetting });
        return { act: 'new_task_setting_keep', id, shown: null };
      }
      const { repositoryPath, setting } = offers.get(String(input.id))!;
      state.sent.push(setting);
      if (state.refusesToSave) return [{ kind: 'not-done', failure: refusal('new-task-setting-not-saved') }];
      const undo = `undo-${before.size}`;
      const was = state.kept[repositoryPath] ?? {};
      state.kept[repositoryPath] = change(repositoryPath, setting);
      before.set(undo, [repositoryPath, was]);
      return [{ kind: 'done', did: { undo } }];
    };
    const preview = (input: Record<string, unknown>) => {
      const path = String(input.repositoryPath);
      const own = of(path);
      const start = input.startsFrom as { kind: string; reference?: string } | undefined;
      const place = input.place as { kind: string; id?: string } | undefined;
      if (!place && own.place && isGone('place')) return { is: 'refused', why: { is: 'placeUnusable', folder: own.place, inside: null } };
      const words = String(input.message).trim().replace(/[.?!]/g, '').toLowerCase().split(/\s+/).join('-');
      const branch = (input.branch as string | null) ?? `${own.prefix ?? ''}${words || 'work-1'}`;
      const folder = place ? (place.kind === 'beside' ? beside(path) : picked.get(place.id!)!) : (own.place ?? beside(path));
      const wanted = start ? (start.kind === 'automatic' ? 'origin/main' : nameOf(start.reference!)) : (own.startingPoint ?? 'origin/main');
      const isBaseGone = !start && own.startingPoint !== undefined && isGone('starting-point');
      const name = isBaseGone ? 'origin/main' : wanted;
      return {
        is: 'would', branch, folder: `${folder}/${branch.replaceAll('/', '-')}`, leftOut: 'ignoredFiles', settingsFile: state.file, unreadable: state.unreadable,
        baseGone: isBaseGone ? { branch: own.startingPoint, base: 'origin/main' } : null,
        problem: /\s|\.\.|~/.test(branch) ? { is: 'nameInvalid' } : null,
        reportRequest: words === '' ? null : 'When the work is over, end your last message with these four headings.',
        from: { name, isRemote: name.startsWith('origin/'), commit: 'a'.repeat(40), committedAt: Date.now() - 3_600_000, fetchedAt: Date.now() - 60_000 },
      };
    };
    const answers: Record<string, (input: Record<string, unknown>) => unknown> = {
      new_task_settings: ({ repositoryPath }) => settings(String(repositoryPath)),
      new_task_setting_keep: keep,
      started_work_preview: preview,
      new_task_settings_show_file: () => true,
      projects_with_new_task_settings: ({ repos }) => {
        state.holderAsks += 1;
        return state.file === 'read' ? (repos as string[]).filter((path) => Object.values(state.kept[path] ?? {}).some((value) => value !== undefined)) : [];
      },
      new_task_settings_start_over: () => {
        Object.assign(state, { file: 'read', kept: {} });
        return true;
      },
      new_task_place_pick: () => {
        const folder = picks.shift() ?? null;
        if (folder === null) return null;
        picked.set(`picked-${folder}`, folder);
        return { is: 'done', value: { id: `picked-${folder}`, folder } };
      },
    };
    // Work's own stand-in answers a preview too. This one goes over it: after every script of the test, before the app's.
    document.addEventListener('readystatechange', () => {
      const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
      shell.__TAURI_INTERNALS__.invoke = async (command, input = {}, options) => {
        const answer = answers[command];
        if (!answer) return below(command, input, options);
        await new Promise((resolve) => setTimeout(resolve, 20));
        return answer(input);
      };
    }, { once: true });
  }, world);
}

/** What the stand-in keeps now, and every press it was sent. */
export const newTasksKept = (page: Page) =>
  page.evaluate(() => {
    const { kept, sent, reads, holderAsks } = (window as unknown as { __newTasks: { kept: Record<string, KeptHere>; sent: NewTaskSetting[]; reads: number; holderAsks: number } }).__newTasks;
    return { kept, sent, reads, holderAsks };
  });

/** Opens the app over three projects, `shop` among them, with Work on screen and the box for a new task open. */
export async function openNewTask(page: Page, world: NewTaskWorld = {}, { locale = 'en', width = 1512, height = 945, isWithProjects = true } = {}): Promise<void> {
  const nowMs = Date.now();
  const board = monitorWorld(nowMs, []);
  const opened: Opened = { folder: DEV, projects: [SHOP, DESKTOP_VAULT_ROOT, BLOG].map(project), moved: [], new: [], isLooking: false, isKept: true };
  await installDesktopRailRuntime(page);
  if (isWithProjects) await fakeProjectsFolder(page, { picks: [{ folder: DESKTOP_VAULT_ROOT }], looks: [{ kind: 'whole' }], closed: opened });
  await installWorkStatusBridge(page, board.rows, board.activity, { over: true, system: 'macos' });
  await fakeNewTasks(page, world);
  await page.setViewportSize({ width, height });
  await page.goto(isWithProjects ? `/${locale}/?guides=off` : `/${locale}/work-status/?guides=off`);
  if (!isWithProjects) return;
  await page.getByTestId('first-run-open').click();
  await page.getByTestId('app-nav-rail').locator('a[href*="/work-status"]').click();
  const shop = page.getByTestId('work-box-projects').getByRole('button', { name: 'shop' });
  await shop.click();
  await expect(shop).toHaveAttribute('aria-pressed', 'true');
}

export async function openNewTaskSettings(page: Page): Promise<void> {
  await page.getByTestId('app-settings-trigger').locator('visible=true').first().click();
  await page.getByTestId('app-settings-nav-newTask').click();
}
