import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';

import type { PairForm } from '../panels/panels';

/** The key of the backslash writes ₩ with a Korean keyboard. */
const SPLIT_LETTERS = ['\\', '₩'];
const splitCombos = () => (isApplePlatform() ? SPLIT_LETTERS.map((key) => ({ key, meta: true, withoutShift: true, withoutControl: true, alt: false })) : [...SPLIT_LETTERS, '|'].map((key) => ({ key, meta: true, shift: true, alt: false })));
/** A terminal leaves Command with Option to the app, and elsewhere Control with Shift and Alt. */
const sideCombo = (key: string) => (isApplePlatform() ? { key, meta: true, withoutShift: true, withoutControl: true, alt: true } : { key, meta: true, shift: true, alt: true });

export const splitKeyWords = (): string => (isApplePlatform() ? '⌘\\' : 'Ctrl+Shift+\\');
export const aloneKeyWords = (): string => (isApplePlatform() ? '⌥⌘↩' : 'Ctrl+Shift+Alt+Enter');
export const crossKeyWords = (form: PairForm): string => (isApplePlatform() ? (form === 'beside' ? '⌥⌘← →' : '⌥⌘↑ ↓') : form === 'beside' ? 'Ctrl+Shift+Alt+← →' : 'Ctrl+Shift+Alt+↑ ↓');

const TOWARDS = { beside: { first: 'ArrowLeft', second: 'ArrowRight' }, stacked: { first: 'ArrowUp', second: 'ArrowDown' } } as const;

/** The keys of the two sides, also while the person types in a terminal. */
export function useSideKeys({ canSplit, form, onSplit, onGo, onAlone }: { canSplit: boolean; form: PairForm | null; onSplit: () => void; onGo: (side: 'first' | 'second') => void; onAlone: () => void }): void {
  const fire = (act: () => void) => () => {
    if (!blockingSurfaceOpen()) act();
  };
  const towards = TOWARDS[form ?? 'beside'];
  const disabled = form === null;
  useTypingShortcuts([
    ...splitCombos().map((combo) => ({ combo, inFields: true, once: true, disabled: !canSplit, onFire: fire(onSplit) })),
    ...(['first', 'second'] as const).map((side) => ({ combo: sideCombo(towards[side]), inFields: true, disabled, onFire: fire(() => onGo(side)) })),
    { combo: sideCombo('Enter'), inFields: true, once: true, disabled, onFire: fire(onAlone) },
  ]);
}
