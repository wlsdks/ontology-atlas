import type { Page } from '@playwright/test';

import type { Found, Look, Opened, Project, ProjectsChange, Worked } from '@/shared/contract/projects-folder';

import { lateRead } from '../../helpers/late-read';
import { fakeOperations } from '../fake-operations';

export const DEV = '/Users/tester/dev';
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.now();

type Planted = Partial<Omit<Project, 'facts'>> & {
  daysAgo?: number;
  worked?: Worked;
  language?: string | null;
  hasMap?: boolean;
  copyOf?: string;
};

/** A project of the folder as the look tells it once it was read. */
export function project(place: string, { daysAgo, worked, language = 'TypeScript', hasMap = false, copyOf, ...of }: Planted = {}): Project {
  const at = place.lastIndexOf('/');
  const isRecent = daysAgo !== undefined && daysAgo <= 30;
  return {
    name: place.slice(at + 1),
    path: `${DEV}/${place}`,
    above: at < 0 ? '' : place.slice(0, at),
    hasGit: true,
    worktrees: 0,
    isHere: true,
    isTicked: isRecent && copyOf === undefined,
    facts: {
      kind: 'read',
      language,
      worked: worked ?? (daysAgo === undefined ? { kind: 'unknown' } : { kind: 'at', at: new Date(NOW - daysAgo * DAY_MS).toISOString() }),
      hasMap,
      copyOf: copyOf === undefined ? null : `${DEV}/${copyOf}`,
    },
    ...of,
  };
}

/** What such a folder holds: work of now and of long ago, copies, and code that was only fetched. */
export const MIXED: readonly Project[] = [
  project('shop-api', { daysAgo: 0, language: 'Java', hasMap: true, worktrees: 2 }),
  project('shop-web', { daysAgo: 1, hasMap: true }),
  project('budget-app', { daysAgo: 3, hasMap: true }),
  project('clients/bistro-site', { daysAgo: 9 }),
  project('blog', { daysAgo: 130, language: 'JavaScript', hasMap: true }),
  project('clients/acme-site', { daysAgo: 210, language: 'JavaScript' }),
  project('clients/acme-api', { daysAgo: 212, language: 'Go' }),
  project('thesis', { daysAgo: 700, language: 'Python' }),
  project('old-bot', { hasGit: false, language: 'Python' }),
  project('old-laptop/shop-api', { daysAgo: 44, language: 'Java', copyOf: 'shop-api' }),
  project('spring-petclinic', { worked: { kind: 'only-fetched' }, language: 'Java' }),
  project('train-ticket', { worked: { kind: 'only-fetched' }, language: 'Java' }),
  project('herdr', { worked: { kind: 'only-fetched' }, language: 'Rust' }),
];

export const found = (projects: readonly Project[], more: Partial<Found> = {}): Found => ({
  projects: [...projects],
  stage: { kind: 'done', ended: 'whole' },
  looked: 214,
  refused: 0,
  slow: 0,
  isDeeper: false,
  ...more,
});

export const several = (projects: readonly Project[], more: Partial<Found> = {}): Look => ({ kind: 'several', found: found(projects, more) });

/** Every project as its name alone, as the look tells it first. */
export const unread = (projects: readonly Project[]): Project[] => projects.map((one) => ({ ...one, isTicked: false, facts: { kind: 'not-read' } }));

export interface FakeFolder {
  /** What each pick answers, in order, the last one again: the picked folder, a refusal's reason, or a cancel. */
  picks?: readonly ({ folder: string } | { barred: string } | null)[];
  looks: Look[];
  /** The look goes on until `stop` is pressed. */
  isEndless?: boolean;
  /** What was chosen in the folder before; else the last choice of this page is what is open. */
  opened?: Opened | null;
  added?: string | { refused: string } | null;
  refusesChange?: 'projects-all-gone';
  /** Opening is held until it is let go. */
  holdsChange?: Promise<void>;
  /** The page of the system's settings does not open. */
  hidesSettings?: boolean;
  /** No answer to what the look has. */
  isMute?: boolean;
}

export interface Presses {
  changes: ProjectsChange[];
  asOne: number;
  stops: number;
  again: number;
  picks: number;
  settings: number;
}

/** Stands in for the desk that Rust keeps (`crates/folder-projects`): `folder.looks` may be changed while it runs. */
export async function fakeProjectsFolder(page: Page, folder: FakeFolder): Promise<Presses> {
  const presses: Presses = { changes: [], asOne: 0, stops: 0, again: 0, picks: 0, settings: 0 };
  let number = 0;
  let standing = DEV;
  let told: Look | null = null;
  let at = 0;
  const look = () => folder.looks[Math.min(at, folder.looks.length - 1)] ?? null;
  const lastChosen = (): Opened | null => {
    const change = presses.changes.at(-1);
    if (change?.kind !== 'only') return null;
    const projects = change.paths.map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), path, above: '', isGone: false }));
    return { folder: standing, projects, moved: [], new: [], isLooking: false, isKept: true };
  };
  await page.exposeFunction('__projectsFolder', (command: string) => {
    if (command === 'projects_folder_show_settings') {
      presses.settings += 1;
      return folder.hidesSettings ? { refusal: 'projects-no-folder-settings' } : { answer: null };
    }
    if (command === 'projects_folder_add') {
      const { added = null } = folder;
      return typeof added === 'object' && added !== null ? { refusal: added.refused } : { answer: added };
    }
    const picks = folder.picks ?? [{ folder: DEV }];
    const picked = picks[Math.min(presses.picks, picks.length - 1)] ?? null;
    presses.picks += 1;
    if (picked === null) return { answer: null };
    if ('barred' in picked) return { refusal: `vault-root-rejected:${picked.barred}` };
    at = 0;
    told = null;
    number += 1;
    standing = picked.folder;
    return { answer: picked.folder };
  });
  await page.addInitScript(() => {
    type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __projectsFolder: (command: string) => Promise<{ answer: unknown } | { refusal: string }>; __asked: string[] };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__asked = [];
    shell.__TAURI_INTERNALS__.invoke = async (command, input, options) => {
      shell.__asked.push(command);
      if (!['projects_folder_pick', 'projects_folder_add', 'projects_folder_show_settings'].includes(command)) return below(command, input, options);
      const said = await shell.__projectsFolder(command);
      if ('refusal' in said) throw said.refusal;
      return said.answer;
    };
  });
  await fakeOperations(page, {
    projects_folder_seen: ({ after }) => {
      if (folder.isMute) return { refused: { ...lateRead(), code: 'deadline-passed' } };
      const now = look();
      if (now !== told) {
        told = now;
        number += 1;
      }
      const isOver = at >= folder.looks.length - 1 && !folder.isEndless;
      const answer = { number, look: number > after ? now : null, isOver };
      if (at < folder.looks.length - 1) at += 1;
      return answer;
    },
    projects_folder_look_again: () => {
      presses.again += 1;
      at = 0;
      told = null;
      return null;
    },
    projects_folder_stop: () => {
      presses.stops += 1;
      folder.isEndless = false;
      return null;
    },
    projects_folder_as_one: () => {
      presses.asOne += 1;
      const now = look();
      return { path: now !== null && (now.kind === 'one' || now.kind === 'inside') ? now.path : standing };
    },
    projects_folder_opened: () => ({ number: 1, opened: folder.opened ?? lastChosen() }),
    projects_folder_change: {
      offer: ({ change }) => {
        if (folder.refusesChange) return { refused: { code: folder.refusesChange, class: 'changed', retry: { kind: 'never' } } };
        presses.changes.push(change);
        return { shown: null };
      },
      press: async () => {
        await folder.holdsChange;
        return [{ kind: 'done', did: null }];
      },
    },
  });
  return presses;
}

/** What the page asked the app for since the last call of this. */
export const askedOfApp = (page: Page) => page.evaluate(() => (window as unknown as { __asked: string[] }).__asked.splice(0));
