import { isApplePlatform } from './command-key';

/** ⌘N; elsewhere with Shift, as Control alone with a letter belongs to the program in a terminal. */
export const newWorktreeKey = () => (isApplePlatform() ? { key: 'n', meta: true, withoutShift: true, withoutControl: true, alt: false } : { key: 'n', meta: true, shift: true, alt: false });

export const newWorktreeKeyWords = (): string => (isApplePlatform() ? '⌘N' : 'Ctrl+Shift+N');
