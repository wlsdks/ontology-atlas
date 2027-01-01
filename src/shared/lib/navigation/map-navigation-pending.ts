import { startTransition, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { focusMapCanvasWhenReady } from '../map-canvas/focus-map-canvas';
import { stripLocalePrefix } from './nav-destination';
import { dropRouteCrossfade, readCrossfadeTarget } from './route-crossfade';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { hasUnsavedText } from './unsaved-text';

interface MapNavigationPending {
  id: number;
  from: string;
  /** The path of a screen pressed just before, which may still be on its way; the address's own otherwise. */
  underWay: string;
  phase: 'preparing' | 'stalled';
  focusCanvas: boolean;
  /** The page under the held screen takes the focus as it arrives: what opens on the map asks for it only once. */
  isPageLive: boolean;
}

/** Whether the screen at `pathname` is not a move made since the press: the one pressed from, or the one then on its way. */
export function isBeforeMapPress(pending: MapNavigationPending, pathname: string): boolean {
  const path = (address: string) => address.split(/[?#]/, 1)[0].replace(/\/$/, '');
  return [pending.from, pending.underWay].some((before) => path(before) === path(pathname));
}

let current: MapNavigationPending | null = null;
let sequence = 0;
let timeout: CancelDelay | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const readMapNavigationPending = () => current;
export function useMapNavigationPending() {
  return useSyncExternalStore(subscribe, readMapNavigationPending, () => null);
}

/** Holds the screen on show until the map has drawn, for a move the router makes itself. */
export function holdScreenForMap(from: string): void {
  begin(() => undefined, from, { focusCanvas: false, isPageLive: true });
}

export function beginMapNavigation(navigate: () => void, from: string, focusCanvas = false): number | null {
  return begin(navigate, from, { focusCanvas, isPageLive: false });
}

function begin(navigate: () => void, from: string, { focusCanvas, isPageLive }: Pick<MapNavigationPending, 'focusCanvas' | 'isPageLive'>): number | null {
  const underWay = stripLocalePrefix(readCrossfadeTarget() ?? window.location.pathname);
  // The rail marks this press from here on, whichever way it goes on.
  dropRouteCrossfade();
  // The leave question answers first, over the text it asks about: a cover would hide that text, and
  // would stay up for a move the person took back.
  if (hasUnsavedText()) {
    navigate();
    return null;
  }
  if (current) {
    if (focusCanvas && !current.focusCanvas) { current = { ...current, focusCanvas: true }; emit(); }
    return current.id;
  }
  timeout?.();
  const id = ++sequence;
  flushSync(() => {
    current = { id, from, underWay, phase: 'preparing', focusCanvas, isPageLive };
    emit();
  });
  // The rail's mark is painted before the map's work holds the thread; the screen stands until the map takes its place.
  afterPaint(() => {
    if (current?.id !== id) return;
    startTransition(() => {
      try { navigate(); }
      catch { markStalled(id); }
    });
  });
  // A hang detector, never simulated progress or successful completion. The
  // original route remains an explicit escape even if navigation never commits.
  timeout = deadline(() => markStalled(id), 15_000);
  return id;
}

function markStalled(id: number) {
  if (current?.id !== id) return;
  current = { ...current, phase: 'stalled' };
  emit();
}

export function cancelMapNavigation(id?: number | null) {
  if (id !== undefined && current?.id !== id) return;
  timeout?.();
  timeout = undefined;
  current = null;
  sequence += 1;
  emit();
}

/** The navigation whose end owes the map canvas focus, once the shell is live again. */
let focusOnRelease: number | null = null;

export function completeMapNavigation(id: number | null) {
  if (id === null || current?.id !== id) return;
  const focus = current.focusCanvas;
  cancelMapNavigation(id);
  if (focus) focusOnRelease = sequence;
}

/**
 * The shell calls this in the commit that lifts `inert` off the page a map navigation held: only
 * then can the canvas take the focus the navigation owed it. A navigation begun since owes nothing.
 */
export function landMapNavigationFocus() {
  if (focusOnRelease === null) return;
  const owed = focusOnRelease === sequence && current === null;
  focusOnRelease = null;
  if (owed) focusMapCanvasWhenReady();
}
