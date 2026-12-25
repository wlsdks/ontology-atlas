import { useEffect, useRef, useState } from 'react';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A list in front this long, with a sign that somebody is there, was looked at. */
export const LOOKED_AFTER_MS = 10_000;
/** While somebody stays at it the time is kept anew, so a long reading is not taken for an absence. */
export const LOOK_RENEWED_MS = 10 * 60_000;

const SIGNS = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;

/** What stands on screen: the branch's bookmark and its newest commit. */
interface ShownList {
  vaultPath: string;
  line: string;
  tip: string;
}

/**
 * Tells Rust the newest commit on screen once the list was looked at; `shown` is `null` while no such
 * list is drawn. Answers whether this list's look was kept.
 */
export function useLookKept(shown: ShownList | null): boolean {
  const key = shown && JSON.stringify([shown.vaultPath, shown.line, shown.tip]);
  const [kept, setKept] = useState<string | null>(null);
  const latest = useRef(shown);
  useEffect(() => { latest.current = shown; });
  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    let isAttended = false;
    let inFront = 0;
    let since = document.visibilityState === 'visible' ? performance.now() : null;
    let keptAt: number | null = null;
    let next: CancelDelay | null = null;
    const frontFor = () => inFront + (since === null ? 0 : performance.now() - since);
    const keep = () => {
      const invoke = nativeInvoke();
      const list = latest.current;
      if (!invoke || !list) return;
      keptAt = frontFor();
      isAttended = false;
      invoke('last_place_write', { rootPath: list.vaultPath, record: { line: list.line, tip: list.tip } }).then(
        () => { if (!cancelled) setKept(key); },
        (error: unknown) => reportWebviewError('unhandledrejection', error),
      );
    };
    const plan = () => {
      next?.();
      next = null;
      if (since === null || !isAttended) return;
      const due = keptAt === null ? LOOKED_AFTER_MS : keptAt + LOOK_RENEWED_MS;
      next = pollAgain(() => { keep(); plan(); }, Math.max(0, due - frontFor()));
    };
    const attend = () => {
      if (isAttended) return;
      isAttended = true;
      plan();
    };
    const turn = () => {
      const isVisible = document.visibilityState === 'visible';
      if (isVisible === (since !== null)) return;
      if (isVisible) since = performance.now();
      else { inFront = frontFor(); since = null; }
      plan();
    };
    for (const sign of SIGNS) window.addEventListener(sign, attend, { passive: true });
    document.addEventListener('visibilitychange', turn);
    return () => {
      cancelled = true;
      next?.();
      for (const sign of SIGNS) window.removeEventListener(sign, attend);
      document.removeEventListener('visibilitychange', turn);
    };
  }, [key]);
  return key !== null && kept === key;
}
