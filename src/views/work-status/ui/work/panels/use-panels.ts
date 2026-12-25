import { useEffect, useRef, useState, type RefObject } from 'react';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { USUAL_CELL_WIDTH } from '@/widgets/terminal';

import { bothStandFrom, keepChoice, narrowed, openPanels, pressed, readChoice, type OpenPanels, type Panel, type PanelChoice } from './panels';

const BOTH_FROM = bothStandFrom(USUAL_CELL_WIDTH);
const isWindowWide = () => window.innerWidth >= BOTH_FROM;

export interface Panels {
  open: OpenPanels;
  press: (panel: Panel) => void;
  /** On each panel's own element and on its button, so the typing focus can go from a panel that folds to its button. */
  listRef: RefObject<HTMLElement | null>;
  resultRef: RefObject<HTMLElement | null>;
  listButtonRef: RefObject<HTMLButtonElement | null>;
  resultButtonRef: RefObject<HTMLButtonElement | null>;
}

/** Which of the two panels beside the agent stand, with Command+B and Option+Command+B, or Control+Shift+B and Control+Shift+Alt+B. */
export function usePanels(hasResult: boolean): Panels {
  const [{ choice, isWide }, setState] = useState(() => ({ choice: readChoice(), isWide: isWindowWide() }));
  const open = openPanels(choice, isWide);
  const listRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const listButtonRef = useRef<HTMLButtonElement>(null);
  const resultButtonRef = useRef<HTMLButtonElement>(null);

  const change = useLatestRef((next: PanelChoice, isNextWide: boolean) => {
    const opens = openPanels(next, isNextWide);
    const focused = document.activeElement;
    if (!opens.list && listRef.current?.contains(focused)) listButtonRef.current?.focus();
    if (!opens.result && resultRef.current?.contains(focused)) resultButtonRef.current?.focus();
    if (next !== choice) keepChoice(next);
    setState({ choice: next, isWide: isNextWide });
  });
  const press = (which: Panel) => change.current(pressed(choice, isWide, which), isWide);

  const crossed = useLatestRef(() => {
    const isNowWide = isWindowWide();
    if (isNowWide !== isWide) change.current(isNowWide ? choice : narrowed(choice), isNowWide);
  });
  useEffect(() => {
    const resized = () => crossed.current();
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, [crossed]);

  const foldKey = isApplePlatform() ? { key: 'b', meta: true, withoutShift: true, withoutControl: true } : { key: 'b', meta: true, shift: true };
  useTypingShortcuts([
    { combo: { ...foldKey, alt: false }, inFields: true, onFire: () => press('list') },
    { combo: { ...foldKey, alt: true }, inFields: true, disabled: !hasResult, onFire: () => press('result') },
  ]);
  return { open, press, listRef, resultRef, listButtonRef, resultButtonRef };
}
