import { useEffect, useState, useSyncExternalStore } from 'react';

import type { OpenProject } from '@/shared/contract/projects-folder';
import { smallMapOf } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { smallMapPaths, type SmallMapPaths } from './small-map-paths';

export type SmallMapState =
  | { kind: 'reading' }
  | { kind: 'drawn'; paths: SmallMapPaths }
  /** Nothing in it says it is one. */
  | { kind: 'no-map' }
  /** Too large to be read beside others; it opens as every map does. */
  | { kind: 'too-large' }
  | { kind: 'unread' };

const READING: SmallMapState = { kind: 'reading' };
/** Coming back to the window sooner reads nothing again. */
const FRESH_MS = 60_000;

/** Of the projects that are open, kept so that coming back to the screen shows them at once. */
let maps: ReadonlyMap<string, SmallMapState> = new Map();
let readAt = Number.NEGATIVE_INFINITY;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function keep(changed: ReadonlyMap<string, SmallMapState>): void {
  maps = changed;
  for (const listener of [...listeners]) listener();
}

async function stateOf(path: string): Promise<SmallMapState> {
  const reply = await smallMapOf(path);
  if (reply.kind === 'failed') return { kind: 'unread' };
  const { map, small } = reply.value;
  if (map === null) return { kind: 'no-map' };
  if (small === null) return { kind: 'too-large' };
  const paths = smallMapPaths(small);
  return paths === null ? { kind: 'no-map' } : { kind: 'drawn', paths };
}

const isSeen = () => document.visibilityState !== 'hidden';

/**
 * The small map of each of `projects`, in their order. Atlas reads one at a time and lets it go, only what is
 * drawn stays here, and nothing is read while the window is hidden.
 */
export function useSmallMaps(projects: readonly OpenProject[]): (path: string) => SmallMapState {
  const held = useSyncExternalStore(subscribe, () => maps, () => maps);
  const [round, setRound] = useState(0);
  const order = useLatestRef(projects);
  /** Reading begins anew only when others are open, not when they stand in another order. */
  const which = projects.map(({ path, isGone }) => `${path}${isGone ? '\n' : ''}`).toSorted().join('\0');

  useEffect(() => {
    const again = () => {
      if (isSeen() && Date.now() - readAt > FRESH_MS) setRound((before) => before + 1);
    };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);

  useEffect(() => {
    let isLeft = false;
    const open = new Set(order.current.map(({ path }) => path));
    keep(new Map([...maps].filter(([path]) => open.has(path))));
    // One that is cut short is not a whole reading: the next look at the screen goes on with it.
    readAt = Number.NEGATIVE_INFINITY;
    void (async () => {
      for (const { path, isGone } of order.current) {
        if (isGone) continue;
        if (isLeft || !isSeen()) return;
        const state = await stateOf(path);
        if (isLeft) return;
        // One that was drawn before stays while its map cannot be read again.
        if (state.kind !== 'unread' || !maps.has(path)) keep(new Map(maps).set(path, state));
      }
      readAt = Date.now();
    })();
    return () => {
      isLeft = true;
    };
  }, [which, round, order]);

  return (path) => held.get(path) ?? READING;
}

/** For a test, which has no other way to a page that was just loaded. */
export function forgetSmallMaps(): void {
  readAt = Number.NEGATIVE_INFINITY;
  keep(new Map());
}
