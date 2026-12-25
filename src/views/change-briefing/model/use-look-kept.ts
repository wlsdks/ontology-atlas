import { useEffect } from 'react';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A list in front this long after a sign that somebody is there was looked at. */
export const LOOKED_AFTER_MS = 10_000;
/** While somebody stays on Merged the time is kept anew, so a long reading is not taken for an absence. */
export const LOOK_RENEWED_MS = 10 * 60_000;

const SIGNS = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;

interface Merged {
  vaultPath: string;
  /** The branch's bookmark. */
  line: string;
  /** The newest commit of the list drawn; `null` where another part of Merged is in view. */
  tip: string | null;
}

interface KeptLook {
  line: string;
  tip: string;
}

const isInFront = () => document.visibilityState === 'visible' && document.hasFocus();

/**
 * Tells Rust the newest commit on screen once the list was looked at, and renews the time of that look
 * while somebody stays on Merged, whichever part they read. `merged` is `null` off Merged. Answers
 * whether the look at this list was kept.
 */
export function useLookKept(merged: Merged | null): boolean {
  const [kept, setKept] = useArrivalMemory<KeptLook | null>('merged:look-kept', null);
  const isOfLine = merged !== null && kept?.line === merged.line;
  const tip = merged?.tip ?? (isOfLine ? kept.tip : null);
  const isKept = isOfLine && kept.tip === tip;
  const vaultPath = merged?.vaultPath ?? null;
  const line = merged?.line ?? null;
  useEffect(() => {
    if (vaultPath === null || line === null || tip === null) return;
    let isAttended = false;
    let next: CancelDelay | null = null;
    /** Time in front since the first sign, or since the look was last kept. */
    let counted = 0;
    let since: number | null = null;
    let due = LOOKED_AFTER_MS;
    const time = () => counted + (since === null ? 0 : performance.now() - since);
    const keep = () => {
      const invoke = nativeInvoke();
      if (!invoke) return;
      counted = 0;
      since = performance.now();
      due = LOOK_RENEWED_MS;
      isAttended = false;
      invoke('last_place_write', { rootPath: vaultPath, record: { line, tip } }).then(
        () => setKept({ line, tip }),
        (error: unknown) => reportWebviewError('unhandledrejection', error),
      );
    };
    const plan = () => {
      next?.();
      next = null;
      if (since !== null && isAttended) next = pollAgain(keep, Math.max(0, due - time()));
    };
    const attend = () => {
      if (isAttended || !isInFront()) return;
      isAttended = true;
      since ??= performance.now();
      plan();
    };
    const turn = () => {
      if (isInFront()) {
        if (since === null && (isAttended || counted > 0)) since = performance.now();
      } else if (since !== null) {
        counted = time();
        since = null;
      }
      plan();
    };
    for (const sign of SIGNS) window.addEventListener(sign, attend, { passive: true });
    for (const change of ['focus', 'blur'] as const) window.addEventListener(change, turn);
    document.addEventListener('visibilitychange', turn);
    return () => {
      next?.();
      for (const sign of SIGNS) window.removeEventListener(sign, attend);
      for (const change of ['focus', 'blur'] as const) window.removeEventListener(change, turn);
      document.removeEventListener('visibilitychange', turn);
    };
  }, [vaultPath, line, tip, setKept]);
  return isKept;
}
