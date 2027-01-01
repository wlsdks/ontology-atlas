import { useEffect, useSyncExternalStore } from 'react';

import type { OpenProject, Opened } from '@/shared/contract/projects-folder';
import { projectsOpened, reopenProjectsOf } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';

const LOOKING_MS = 400;
/** Opening them again asks the disk, which is quick unless it sleeps. */
const REOPENING_MS = 100;

/** The projects open together, as Atlas last told them; `null` where no folder of several is open. */
let choice: Opened | null = null;
/** The answer that told them. */
let told = 0;
let next: CancelDelay | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Asks for what is newer, and again while Atlas still looks for moved and new ones. */
export async function readOpenChoice(): Promise<Opened | null> {
  const reply = await projectsOpened(told);
  // What was told before stands until there is something newer.
  if (reply.kind === 'ok' && reply.value.number > told) {
    told = reply.value.number;
    choice = reply.value.opened;
    for (const listener of [...listeners]) listener();
  }
  next?.();
  next = choice?.isLooking && reply.kind === 'ok' ? pollAgain(() => void readOpenChoice(), LOOKING_MS) : null;
  return choice;
}

const chosen = () => choice;
const nothingChosen = () => null;

export function useOpenChoice(): Opened | null {
  return useSyncExternalStore(subscribe, chosen, nothingChosen);
}

/** Whether `place` is the project at `project`, or stands in it as its map does. */
export const standsIn = (place: string, project: string): boolean => place === project || place.startsWith(`${project}${project.includes('\\') ? '\\' : '/'}`);

/** The open project that `place` is, or stands in, as its map does; of two, the inner one. */
export function projectAround(opened: Pick<Opened, 'projects'> | null, place: string | null): OpenProject | null {
  const around = place === null ? [] : (opened?.projects ?? []).filter(({ path }) => standsIn(place, path));
  return around.reduce<OpenProject | null>((inner, one) => (inner === null || one.path.length > inner.path.length ? one : inner), null);
}

const after = (delayMs: number) => new Promise<void>((resolve) => void pollAgain(resolve, delayMs));

/** Looks again where the projects stand that were chosen with the one at `project`, and ends once Atlas knows. */
export async function lookAgainAround(project: string): Promise<void> {
  await readOpenChoice();
  const before = told;
  const asked = await reopenProjectsOf(project);
  if (asked.kind !== 'ok') return;
  while (told === before || choice?.isLooking) {
    await after(told === before ? REOPENING_MS : LOOKING_MS);
    await readOpenChoice();
  }
}

/** One that went from its place, or came back to it, since the last look; `undefined` where each is as told. */
async function movedSince(projects: readonly OpenProject[]): Promise<OpenProject | undefined> {
  const stands = await Promise.all(projects.map(({ path, isGone }) => tauriVaultPathExists(path, 'directory').catch(() => !isGone)));
  return projects.find(({ isGone }, at) => stands[at] === isGone);
}

/** Looks again as the page comes up and as the window is come back to, only where a project left or came back. */
export function useFollowPlaces(): void {
  useEffect(() => {
    let isLeft = false;
    let isBusy = false;
    const compare = async () => {
      if (isBusy) return;
      isBusy = true;
      try {
        const opened = await readOpenChoice();
        const moved = opened === null || opened.isLooking ? undefined : await movedSince(opened.projects);
        if (moved && !isLeft) await lookAgainAround(moved.path);
      } finally {
        isBusy = false;
      }
    };
    const read = () => void compare();
    read();
    window.addEventListener('focus', read);
    return () => {
      isLeft = true;
      window.removeEventListener('focus', read);
    };
  }, []);
}

/** Keeps the choice in step with the folder in front: what was chosen with it is open again after a restart. */
export function useFollowOpenChoice(inFront: string | null): void {
  useEffect(() => {
    let isLeft = false;
    let wait: CancelDelay | null = null;
    const untilNewer = async (before: number) => {
      await readOpenChoice();
      if (!isLeft && told === before) wait = pollAgain(() => void untilNewer(before), REOPENING_MS);
    };
    void readOpenChoice().then(async (opened) => {
      if (isLeft || inFront === null || projectAround(opened, inFront)) return;
      const before = told;
      const asked = await reopenProjectsOf(inFront);
      if (!isLeft && asked.kind === 'ok') await untilNewer(before);
    });
    return () => {
      isLeft = true;
      wait?.();
    };
  }, [inFront]);
  useEffect(() => {
    const read = () => void readOpenChoice();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);
}
