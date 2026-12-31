import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { sameMeaningProgress, type MeaningProgress } from './meaning-run';

/** The meaning run's figures reach the card and the rail at most this often (four a second). */
export const MEANING_PROGRESS_INTERVAL_MS = 250;

/** The meaning run's figures: apart from the snapshot, paced, and only the latest kept. */
let progress: MeaningProgress | null = null;
let pendingProgress: MeaningProgress | null = null;
let progressAt = Number.NEGATIVE_INFINITY;
let progressTimer: CancelDelay | null = null;
const progressListeners = new Set<() => void>();

export function setProgress(next: MeaningProgress | null, at: number) {
  progressTimer?.();
  progressTimer = null;
  pendingProgress = null;
  progressAt = at;
  if (sameMeaningProgress(progress, next)) return;
  progress = next;
  progressListeners.forEach((listener) => listener());
}

/**
 * Publishes at once when the last publish is an interval old, else holds the figure for the end of
 * the interval; a figure held is replaced, never queued, so nothing is kept per event.
 */
export function paceProgress(next: MeaningProgress, at: number) {
  const wait = progressAt + MEANING_PROGRESS_INTERVAL_MS - at;
  if (wait <= 0) {
    setProgress(next, at);
    return;
  }
  pendingProgress = next;
  progressTimer ??= pollAgain(() => {
    progressTimer = null;
    if (pendingProgress) setProgress(pendingProgress, progressAt + MEANING_PROGRESS_INTERVAL_MS);
  }, wait);
}

export const readProgress = () => progress;

export function subscribeToProgress(listener: () => void) {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function clearProgress() {
  progressTimer?.();
  progressTimer = null;
  pendingProgress = null;
  progress = null;
  progressAt = Number.NEGATIVE_INFINITY;
  progressListeners.forEach((listener) => listener());
}
