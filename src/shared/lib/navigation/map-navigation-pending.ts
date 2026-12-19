import { startTransition, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { focusMapCanvasWhenReady } from '../map-canvas/focus-map-canvas';
import { readCrossfadeBudgetMs } from './route-crossfade';
import { afterDelay, type CancelDelay } from '@/shared/lib/scheduling/sleep';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';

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

export function beginMapNavigation(navigate: () => void, from: string, focusCanvas = false) {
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
  afterDelay(() => { covered = true; proceed(); }, readCrossfadeBudgetMs());
  afterPaint(() => { painted = true; proceed(); });
  // A hang detector, never simulated progress or successful completion. The
  // original route remains an explicit escape even if navigation never commits.
  timeout = afterDelay(() => markStalled(id), 15_000);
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

export function completeMapNavigation(id: number | null) {
  if (id === null || current?.id !== id) return;
  const focus = current.focusCanvas;
  cancelMapNavigation(id);
  const generation = sequence;
  if (focus) requestAnimationFrame(() => {
    if (sequence === generation && current === null) focusMapCanvasWhenReady();
  });
}
