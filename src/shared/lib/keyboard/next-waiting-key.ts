import { isApplePlatform } from './command-key';

/** ⌘', beside the ⌘; that goes to the open task's question; elsewhere with Shift, as Control alone belongs to the program in a terminal. */
export const nextWaitingKeys = () =>
  isApplePlatform() ? [{ key: "'", meta: true, withoutShift: true, withoutControl: true, alt: false }] : ["'", '"'].map((key) => ({ key, meta: true, shift: true, alt: false }));
