import { useEffect, useRef, useState, type RefObject } from 'react';

import type { PagePlace } from '@/shared/contract/web-tab';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { isOverPage, isWhollyCovered, placeOf } from '@/shared/lib/web-tab/seat-cover';
import { webTabLink } from '@/shared/lib/web-tab/tauri-web-tab';

/** Frames without a change after which nothing moves: longer than a menu takes to open. */
const RESTS_AFTER = 24;
/** Frames that a page shown again, or the picture of one, needs to be on the screen. */
const DRAWN_AFTER = 3;

/** What can move the page, or bring something of Atlas over it. */
const HEARD = ['pointerover', 'pointerdown', 'pointerup', 'keydown', 'focusin', 'focusout', 'transitionrun', 'animationstart'] as const;

/** What tells that Atlas has the keyboard, and whether for good: a key, a press, or a field of its own. */
const TAKEN = ['keydown', 'pointerdown', 'focusin'] as const;

interface Keyboard {
  isThere: boolean;
  /** The page had it, and nothing of Atlas has taken it for good since. */
  isOwed: boolean;
  /** Where a menu that closed put the focus of Atlas's own page while the web page had the keyboard. */
  rests: Element | null;
}

/**
 * Keeps the native page `page` where `stage` is drawn, with holes for what of Atlas lies over it. Under a dialog
 * or a moving edge its picture stands in for it: the answer is that picture's address. `null` shows no page.
 * `hasKeyboard` is the page's own word; a key of Atlas takes the keyboard from it, and it goes back when nothing took it.
 */
export function useSeat(stage: RefObject<HTMLElement | null>, page: number | null, hasKeyboard: boolean): string | null {
  const [picture, setPicture] = useState<string | null>(null);
  const keyboard = useRef<Keyboard>({ isThere: false, isOwed: false, rests: null });
  useEffect(() => {
    keyboard.current.isThere = hasKeyboard;
    if (!hasKeyboard) return;
    keyboard.current = { isThere: true, isOwed: true, rests: null };
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    // A press in the page tells Atlas nothing else: what hangs over the page closes, as by a press beside it.
    stage.current?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  }, [stage, hasKeyboard]);
  useEffect(() => {
    const element = stage.current;
    if (page === null || !element) return undefined;
    let sent = '';
    let still = 0;
    let isAsked = false;
    let stands: { url: string; frames: number; isLeaving: boolean } | null = null;
    let isGone = false;

    const send = (place: PagePlace | null) => {
      const next = JSON.stringify(place);
      if (next === sent) return;
      sent = next;
      still = 0;
      webTabLink.place(page, place);
    };
    const letGo = () => {
      if (stands) URL.revokeObjectURL(stands.url);
      stands = null;
      setPicture(null);
    };
    const take = async () => {
      isAsked = true;
      const drawn = await webTabLink.picture(page);
      const url = drawn && URL.createObjectURL(drawn);
      const image = new Image();
      if (url) image.src = url;
      const isReady = url !== null && (await image.decode().then(() => true, () => false));
      if (!isReady || isGone || !isWhollyCovered()) {
        // Without a picture the page stays, with a hole for the dialog; it is not asked again under this one.
        if (url) URL.revokeObjectURL(url);
      } else {
        stands = { url, frames: 0, isLeaving: false };
        setPicture(url);
      }
      loop.request();
    };

    const loop = createFrameLoop(() => {
      const isCovered = isWhollyCovered();
      if (isCovered && !isAsked) void take();
      if (stands) stands.frames += 1;
      if (stands && isCovered && !stands.isLeaving) {
        // Hidden only once its picture is on the screen, so nothing blinks.
        if (stands.frames > DRAWN_AFTER) send(null);
      } else {
        send(placeOf(element));
        if (stands && !stands.isLeaving) stands = { ...stands, frames: 0, isLeaving: true };
        else if (stands && stands.frames > DRAWN_AFTER) letGo();
      }
      if (!isCovered && !stands) isAsked = false;
      still += 1;
      const isSwapping = stands !== null && (stands.isLeaving || stands.frames <= DRAWN_AFTER);
      const goesOn = isSwapping || still < RESTS_AFTER;
      const { isThere, isOwed, rests } = keyboard.current;
      const isFree = document.activeElement === document.body || document.activeElement === rests;
      if (!goesOn && isOwed && !isThere && !isCovered && isFree) webTabLink.focus(page);
      return goesOn;
    });
    const look = () => {
      still = 0;
      loop.request();
    };

    const resized = new ResizeObserver(look);
    resized.observe(element);
    const changed = new MutationObserver(look);
    changed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-modal', 'data-dragging', 'data-transient-surface'] });
    for (const kind of HEARD) document.addEventListener(kind, look, true);
    window.addEventListener('resize', look);
    const takes = (event: Event) => {
      const now = keyboard.current;
      if (event.type === 'keydown') now.isThere = false;
      else if (event.type === 'pointerdown') now.isOwed &&= !event.isTrusted;
      else if (now.isThere) now.rests = event.target as Element;
      else if (event.target !== now.rests && !isOverPage(event.target as Element)) now.isOwed = false;
    };
    for (const kind of TAKEN) document.addEventListener(kind, takes, true);
    look();
    return () => {
      isGone = true;
      loop.stop();
      resized.disconnect();
      changed.disconnect();
      for (const kind of HEARD) document.removeEventListener(kind, look, true);
      window.removeEventListener('resize', look);
      for (const kind of TAKEN) document.removeEventListener(kind, takes, true);
      letGo();
      webTabLink.place(page, null);
    };
  }, [stage, page]);
  return page === null ? null : picture;
}
