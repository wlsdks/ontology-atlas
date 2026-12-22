import { startTransition, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { focusMapCanvasWhenReady } from '../map-canvas/focus-map-canvas';
import { readCrossfadeBudgetMs } from './route-crossfade';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';
import { deadline, holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { hasUnsavedText } from './unsaved-text';

interface MapNavigationPending {
  id: number;
  from: string;
  phase: 'preparing' | 'stalled';
  focusCanvas: boolean;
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

export function beginMapNavigation(navigate: () => void, from: string, focusCanvas = false): number | null {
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
    current = { id, from, phase: 'preparing', focusCanvas };
    emit();
  });
  let painted = false;
  let covered = false;
  const proceed = () => {
    if (!painted || !covered || current?.id !== id) return;
    startTransition(() => {
      try { navigate(); }
      catch { markStalled(id); }
    });
  };
  holdFor(() => { covered = true; proceed(); }, readCrossfadeBudgetMs());
  afterPaint(() => { painted = true; proceed(); });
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
