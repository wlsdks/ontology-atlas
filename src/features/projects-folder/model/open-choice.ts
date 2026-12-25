import { useEffect, useSyncExternalStore } from 'react';

import type { OpenProject, Opened } from '@/shared/contract/projects-folder';
import { projectsOpened, reopenProjectsOf } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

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
export function projectAround(opened: Opened | null, place: string | null): OpenProject | null {
  const around = place === null ? [] : (opened?.projects ?? []).filter(({ path }) => standsIn(place, path));
  return around.reduce<OpenProject | null>((inner, one) => (inner === null || one.path.length > inner.path.length ? one : inner), null);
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

/** For a test, which has no other way to a page that was just loaded. */
export function forgetOpenChoice(): void {
  next?.();
  next = null;
  choice = null;
  told = 0;
}
