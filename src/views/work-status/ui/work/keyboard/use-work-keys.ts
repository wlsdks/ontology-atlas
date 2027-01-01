import { useEffect, useEffectEvent, type RefObject } from 'react';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { useClaimShellKey } from '@/shared/lib/keyboard/shell-key-claims';
import { taskResultKeys } from '@/shared/lib/keyboard/task-result-key';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import type { Monitor } from '@/widgets/work-monitor';

import { workDesk } from '../desk';
import type { Middle } from '../middle/use-middle';
import type { WhatIsOpen } from '../open/use-what-is-open';
import type { TypingFocus } from './use-typing-focus';

/** From the conversation to its terminal and back; with Control alone the letter belongs to the program. */
const placeKey = () => (isApplePlatform() ? { key: 'j', meta: true, withoutShift: true, withoutControl: true, alt: false } : { key: 'j', meta: true, shift: true, alt: false });

export function usePlaceKey({ canChoosePlace, isInTalk, turnTo }: Middle): void {
  useTypingShortcuts([{ combo: placeKey(), inFields: true, disabled: !canChoosePlace, onFire: () => turnTo(isInTalk ? 'terminal' : 'talk') }]);
}

/** The key that leaves a terminal, where no terminal has the keyboard: to what changed, and from there to the task's row. */
export function useResultKey({ focusResult, focusRow }: TypingFocus, { isOff, isInFile }: { isOff: boolean; isInFile: boolean }): void {
  useTypingShortcuts(taskResultKeys().map((combo) => ({ combo, inFields: true, disabled: isOff, onFire: isInFile ? focusRow : focusResult })));
}

/** Escape leaves the place first, as its own row does: a session open before it, or marked on it, is then in the pane. */
export function useEscapeFromOpen({ place, chosen, selectedKey }: WhatIsOpen, go: Monitor['go'], listRef: RefObject<HTMLElement | null>): void {
  useScreenEscape(selectedKey !== null || place !== null, () => {
    if (place) go.openTab('sessions');
    else go.select(null);
    // The keyboard stays by what it left; one that typed in a terminal goes back to it.
    if (workDesk.focused() !== null) return;
    if (place) document.querySelector<HTMLElement>('[data-place="worktrees"]')?.focus({ preventScroll: true });
    else listRef.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(chosen ?? '')}"]`)?.focus({ preventScroll: true });
  });
}

/** Work has the page itself, so the key and every press for a new task lead to its sentence. */
export function useNewTaskKey(isUnusable: boolean, startNew: () => void): void {
  useClaimShellKey('newWorktree', !isUnusable);
  const takeTheKey = useEffectEvent(() => {
    if (!newWorktreeWindow.isOpen() || isUnusable) return;
    newWorktreeWindow.close();
    startNew();
  });
  useEffect(() => newWorktreeWindow.subscribe(() => takeTheKey()), []);
}
