import { useEffect, useEffectEvent } from 'react';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';

/** Elsewhere than on a Mac with Shift, as Control alone with a letter belongs to the program in a terminal. */
const withCommand = (key: string) => (isApplePlatform() ? { key, meta: true, withoutShift: true, withoutControl: true, alt: false } : { key, meta: true, shift: true, alt: false });

export const newTabKeyWords = (): string => (isApplePlatform() ? '⌘T' : 'Ctrl+Shift+T');

const PLACES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The keys every window with tabs has, also while the person types in a terminal. `null` where no tabs stand. */
export function useTabKeys(tabs: { keys: readonly string[]; shown: string; onChoose: (key: string) => void; onAdd: () => void; onClose: () => void } | null): void {
  const fire = (act: (of: NonNullable<typeof tabs>) => void) => () => {
    if (tabs && !blockingSurfaceOpen()) act(tabs);
  };
  const disabled = tabs === null;
  useTypingShortcuts([
    { combo: withCommand('t'), inFields: true, once: true, disabled, onFire: fire(({ onAdd }) => onAdd()) },
    { combo: withCommand('w'), inFields: true, once: true, disabled, onFire: fire(({ onClose }) => onClose()) },
    ...(isApplePlatform() ? PLACES.map((place) => ({ combo: withCommand(String(place)), inFields: true, disabled: disabled || place > tabs.keys.length, onFire: fire(({ keys, onChoose }) => onChoose(keys[place - 1]!)) })) : []),
  ]);
  const turn = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Tab' || !event.ctrlKey || event.metaKey || event.altKey || !tabs || blockingSurfaceOpen()) return;
    // Before the terminal, which would send its program a tab.
    event.preventDefault();
    event.stopPropagation();
    const { keys, shown, onChoose } = tabs;
    onChoose(keys[(keys.indexOf(shown) + (event.shiftKey ? keys.length - 1 : 1)) % keys.length]!);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => turn(event);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);
}
