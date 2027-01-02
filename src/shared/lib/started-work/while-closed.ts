import { useSyncExternalStore } from 'react';

import type { TaskMeanwhile, WhileClosed } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

const KEY = 'work-while-closed';
/** After a restart of a moment, as at an update, the person is still where they were. */
const SHORTEST_TOLD_MS = 60_000;

/** What of it the person gets to see: a page of all tasks, or the one task itself. */
export type MeanwhileShown = { is: 'page'; of: WhileClosed } | { is: 'task'; task: string };

/** One that had nothing to do all the while is no news, and neither is one that only works on. */
const isTold = ({ did }: TaskMeanwhile) => did.kind !== 'rested';
const isNews = ({ did }: TaskMeanwhile) => did.kind !== 'rested' && did.kind !== 'works';

export function shownOf(whileClosed: WhileClosed | null): MeanwhileShown | null {
  if (whileClosed === null || Date.parse(whileClosed.openedAt) - Date.parse(whileClosed.closedAt) < SHORTEST_TOLD_MS) return null;
  const tasks = whileClosed.tasks.filter(isTold);
  if (!tasks.some(isNews)) return null;
  return tasks.length === 1 ? { is: 'task', task: tasks[0]!.task } : { is: 'page', of: { ...whileClosed, tasks } };
}

/** `undefined` until Rust answered. */
let told: WhileClosed | null | undefined;
let asking: Promise<WhileClosed | null | undefined> | null = null;
const listeners = new Set<() => void>();

interface Kept {
  closedAt: string;
  /** Once led there, a person is not led there again; once put away, its tab is gone as well. */
  is: 'led-there' | 'put-away';
}

function keptOf(closedAt: string): Kept['is'] | null {
  const kept = readStoredJson(KEY) as Partial<Kept> | null | undefined;
  return kept?.closedAt === closedAt && (kept.is === 'led-there' || kept.is === 'put-away') ? kept.is : null;
}

function keep(is: Kept['is']) {
  if (told) writeStoredJson(KEY, { closedAt: told.closedAt, is } satisfies Kept);
}

const tell = () => listeners.forEach((listener) => listener());

/** What the agents did while Atlas was closed, `undefined` where Atlas gave no answer. It finds that once as it opens, so it is asked once. */
export function askWhileClosed(): Promise<WhileClosed | null | undefined> {
  asking ??= call('task_while_closed', {}).then((reply) => {
    if (reply.kind !== 'ok') {
      asking = null;
      return undefined;
    }
    told = reply.value.whileClosed;
    tell();
    return told;
  });
  return asking;
}

/** Where the person is led, once; `null` where nothing is to be told, or they were there. */
export function leadsTo(): MeanwhileShown | null {
  if (!told || keptOf(told.closedAt) !== null) return null;
  const shown = shownOf(told);
  if (shown) keep('led-there');
  return shown;
}

export function putWhileClosedAway(): void {
  keep('put-away');
  tell();
}

let page: { of: WhileClosed | null | undefined; isAway: boolean; now: WhileClosed | null | undefined } = { of: undefined, isAway: false, now: undefined };
function pageNow(): WhileClosed | null | undefined {
  const isAway = told ? keptOf(told.closedAt) === 'put-away' : false;
  if (page.of !== told || page.isAway !== isAway) {
    const shown = told && !isAway ? shownOf(told) : null;
    page = { of: told, isAway, now: told === undefined ? undefined : shown?.is === 'page' ? shown.of : null };
  }
  return page.now;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What the page of it tells; `null` where there is none or it was put away, `undefined` until that is known. */
export const useWhileClosedPage = (): WhileClosed | null | undefined => useSyncExternalStore(subscribe, pageNow, () => undefined);

const heard = () => told;
/** What one task did, whether or not a page tells it. */
export const useMeanwhileOf = (task: string | null): { closedAt: string; openedAt: string; did: TaskMeanwhile } | null => {
  const all = useSyncExternalStore(subscribe, heard, () => undefined);
  const did = task === null ? undefined : all?.tasks.find((one) => one.task === task);
  return all && did ? { closedAt: all.closedAt, openedAt: all.openedAt, did } : null;
};

/** For a test, which begins as Atlas does. */
export function forgetWhileClosed(): void {
  told = undefined;
  asking = null;
  tell();
}
