import { isApplePlatform } from './command-key';

/** ⌘;, which leaves a terminal as well; elsewhere with Shift, as Control alone belongs to the program in a terminal. */
export const taskResultKeys = () =>
  isApplePlatform() ? [{ key: ';', meta: true, withoutShift: true, withoutControl: true, alt: false }] : [';', ':'].map((key) => ({ key, meta: true, shift: true, alt: false }));

export const taskResultKeyWords = (): string => (isApplePlatform() ? '⌘;' : 'Ctrl+Shift+;');
