import { useEffect, useRef, useState, type RefObject } from 'react';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { readRailWidth, subscribeRailNames } from '@/shared/lib/preferences/rail-names';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { rootFontPx } from '@/shared/ui/tokens/root-font-size';
import { USUAL_CELL_WIDTH } from '@/features/terminal';

import { keepChoice, narrowed, openPanels, pressed, readChoice, roomIn, type OpenPanels, type Panel, type PanelChoice, type Room } from './panels';

const roomNow = () => roomIn(window.innerWidth, { cell: USUAL_CELL_WIDTH, rem: rootFontPx(), rail: readRailWidth() });

export interface Panels {
  room: Room;
  open: OpenPanels;
  press: (panel: Panel) => void;
  /** On each panel's own element and on its button, so the typing focus can go from a panel that folds to its button. */
  listRef: RefObject<HTMLElement | null>;
  resultRef: RefObject<HTMLElement | null>;
  listButtonRef: RefObject<HTMLButtonElement | null>;
  resultButtonRef: RefObject<HTMLButtonElement | null>;
}

/** `hasResult` is `both` for a result that stands only where both panels do. Which of the two panels beside the agent stand, with Command+B and Option+Command+B, or Control+Shift+B and Control+Shift+Alt+B. */
export function usePanels(hasResult: boolean | 'both'): Panels {
  const [{ choice, room, over }, setState] = useState<{ choice: PanelChoice; room: Room; over: Panel | 'none' }>(() => ({ choice: readChoice(), room: roomNow(), over: 'none' }));
  const open = openPanels(choice, room, over);
  const listRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const listButtonRef = useRef<HTMLButtonElement>(null);
  const resultButtonRef = useRef<HTMLButtonElement>(null);

  const change = useLatestRef((next: PanelChoice, nextRoom: Room, nextOver: Panel | 'none' = 'none') => {
    const opens = openPanels(next, nextRoom, nextOver);
    const focused = document.activeElement;
    if (!opens.list && listRef.current?.contains(focused)) listButtonRef.current?.focus();
    if (!opens.result && resultRef.current?.contains(focused)) resultButtonRef.current?.focus();
    if (next !== choice) keepChoice(next);
    setState({ choice: next, room: nextRoom, over: nextOver });
  });
  const press = (which: Panel) =>
    room === 'none' ? change.current(choice, room, over === which ? 'none' : which) : change.current(pressed(choice, room === 'both', which), room);

  const crossed = useLatestRef(() => {
    const now = roomNow();
    if (now !== room) change.current(room === 'both' ? narrowed(choice) : choice, now);
  });
  useEffect(() => {
    const resized = () => crossed.current();
    window.addEventListener('resize', resized);
    const forgetRail = subscribeRailNames(resized);
    return () => {
      window.removeEventListener('resize', resized);
      forgetRail();
    };
  }, [crossed]);

  const foldKey = isApplePlatform() ? { key: 'b', meta: true, withoutShift: true, withoutControl: true } : { key: 'b', meta: true, shift: true };
  useTypingShortcuts([
    { combo: { ...foldKey, alt: false }, inFields: true, onFire: () => press('list') },
    { combo: { ...foldKey, alt: true }, inFields: true, disabled: hasResult === 'both' ? room !== 'both' : !hasResult, onFire: () => press('result') },
  ]);
  return { room, open, press, listRef, resultRef, listButtonRef, resultButtonRef };
}
