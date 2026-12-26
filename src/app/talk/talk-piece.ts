import { useCallback, useEffect, useState } from 'react';

import type { AppLocale } from '@/i18n/locales';
import { loadLaterMessages } from '@/i18n/workbench-catalog';
import { TALK_NAMESPACES } from '@/i18n/workbench-namespaces';
import { whenIdle } from '@/shared/lib/scheduling/when-idle';

type TalkPiece = typeof import('./TalkPiece').TalkPiece;

/** Kept once it has arrived, so a frame mounted later draws the talk in its first render. */
let arrived: TalkPiece | null = null;

async function loadTalkPiece(locale: AppLocale): Promise<TalkPiece> {
  const [{ TalkPiece }] = await Promise.all([import('./TalkPiece'), loadLaterMessages(locale, TALK_NAMESPACES)]);
  arrived = TalkPiece;
  return TalkPiece;
}

/**
 * The talk's code and words, no part of any first load. They are fetched once a screen has a place for
 * the talk: at once while it is open, else when the screen before the person has been painted. Held in
 * state, not behind `lazy`, which would suspend on its first render even when the code is there.
 */
export function useTalkPiece({ hasPlace, isOpen, locale }: { hasPlace: boolean; isOpen: boolean; locale: AppLocale }): {
  piece: TalkPiece | null;
  failure: Error | null;
  retry: () => void;
} {
  const [piece, setPiece] = useState<TalkPiece | null>(() => arrived);
  const [failure, setFailure] = useState<Error | null>(null);
  // A failure is of the press it met: the next press, or the next screen that comes, tries again.
  if (failure && !isOpen) setFailure(null);
  const isNeeded = hasPlace && piece === null && failure === null;
  useEffect(() => {
    if (!isNeeded) return undefined;
    let isWanted = true;
    const load = () => void loadTalkPiece(locale).then(
      (loaded) => { if (isWanted) setPiece(() => loaded); },
      // Nobody waited for one fetched ahead: opening the panel fetches it again.
      (reason: unknown) => { if (isWanted && isOpen) setFailure(reason instanceof Error ? reason : new Error(String(reason))); },
    );
    const withdraw = isOpen ? undefined : whenIdle(load);
    if (isOpen) load();
    return () => {
      isWanted = false;
      withdraw?.();
    };
  }, [isNeeded, isOpen, locale]);
  const retry = useCallback(() => setFailure(null), []);
  return { piece, failure, retry };
}
