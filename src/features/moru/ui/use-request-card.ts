import { useCallback, useEffect, useEffectEvent, useState } from 'react';

import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { holdFor } from '@/shared/lib/scheduling/delays';

import { focusHim } from '../lib/focus-him';
import type { MoruRequest } from '../model/moru-talk';
import { requestIdOf, seenRequest } from '../model/seen-request';
import { NO_PRESS_YET_MS } from './MoruRequestCard';

/** The least a card stands from when its buttons take a press. */
export const CARD_STAYS_MS = 2_000;
export const HOVER_BRINGS_BACK_MS = 500;
/** Long enough to cross from him to his card. */
export const REACH_MS = 300;

const CARD = '[data-testid="moru-request"]';
const HIS_OWN = '[data-moru-own]';

type By = 'pointer' | 'focus';
type On = 'him' | 'card';

export interface RequestCard {
  isUp: boolean;
  /** The pointer or the focus came to him or to his card, or left it. */
  enter: (by: By, on: On) => void;
  leave: (by: By) => void;
  /** The Tab key brought the person to him; focus put on him by the app brings nothing back. */
  reachedByKey: () => void;
  /** Folds it into him, who takes the focus it had. */
  fold: () => void;
}

/**
 * The card of the request that waits, and how it folds into him: whole when the request comes, gone at
 * the first press, key or turn of the wheel elsewhere once it has stood its time, and back while the
 * person is on him. A request seen once never shows itself again.
 */
export function useRequestCard(request: MoruRequest | null, isBlocked: boolean): RequestCard {
  const key = request && requestIdOf(request);
  const [foldedKey, setFoldedKey] = useState<string | null>(() => (key !== null && seenRequest.is(key) ? key : null));
  const [isBack, setBack] = useState(false);
  const [near, setNear] = useState<Record<By, On | null>>({ pointer: null, focus: null });
  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) {
    setShownKey(key);
    setBack(false);
    // The card leaves from under the pointer, which is told nothing of it.
    if (near.pointer === 'card') setNear({ ...near, pointer: null });
  }
  const isFolded = key !== null && foldedKey === key;
  const isUp = key !== null && !isBlocked && (!isFolded || isBack);
  const isNear = near.pointer !== null || near.focus !== null;

  const hide = useCallback(() => {
    if (key === null) return;
    seenRequest.mark(key);
    setFoldedKey(key);
    setBack(false);
    setNear((was) => (was.pointer === 'card' ? { ...was, pointer: null } : was));
  }, [key]);

  const isRead = request !== null && request.read !== 'reading';
  const isFirst = isUp && !isFolded;
  const hideFromOutside = useEffectEvent((event: Event) => {
    if (event.target instanceof Element && event.target.closest(HIS_OWN)) return;
    if (document.querySelector(CARD)?.matches(':hover, :focus-within')) return;
    hide();
  });
  useEffect(() => {
    if (!isFirst || !isRead || key === null) return undefined;
    const events = ['pointerdown', 'wheel', 'keydown'] as const;
    const listen = (event: Event) => hideFromOutside(event);
    let hasStood = false;
    const withdraw = holdFor(() => {
      hasStood = true;
      for (const event of events) window.addEventListener(event, listen, { capture: true, passive: true });
    }, NO_PRESS_YET_MS + CARD_STAYS_MS);
    return () => {
      withdraw();
      // A card that stood its time is not shown again, wherever he goes from here.
      if (hasStood) {
        seenRequest.mark(key);
        setFoldedKey(key);
      }
      for (const event of events) window.removeEventListener(event, listen, { capture: true });
    };
  }, [isFirst, isRead, key]);

  const isPointedAt = near.pointer === 'him';
  useEffect(() => (isFolded && isPointedAt ? holdFor(() => setBack(true), HOVER_BRINGS_BACK_MS) : undefined), [isFolded, isPointedAt]);
  useEffect(() => (isBack && !isNear ? holdFor(() => setBack(false), REACH_MS) : undefined), [isBack, isNear]);

  const fold = useCallback(() => {
    const hadFocus = document.activeElement?.matches(`body, ${CARD} *`) ?? false;
    hide();
    if (hadFocus) focusHim();
  }, [hide]);
  useEscapeLayer({ open: isUp && near.focus !== null, onEscape: fold });

  return {
    isUp,
    enter: useCallback((by, on) => setNear((was) => ({ ...was, [by]: on })), []),
    leave: useCallback((by) => setNear((was) => ({ ...was, [by]: null })), []),
    reachedByKey: useCallback(() => setBack(true), []),
    fold,
  };
}
