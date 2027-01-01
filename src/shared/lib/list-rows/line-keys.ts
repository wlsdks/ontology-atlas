import type { KeyboardEvent } from 'react';

const stepOf = (event: KeyboardEvent): -1 | 1 | null =>
  !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ? null : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : null;

/** Moves `key` one place along `keys` by `Alt` with an arrow; `false` leaves the key that was pressed to others. */
export function movedByKey(event: KeyboardEvent, keys: readonly string[], key: string, move: (next: readonly string[], to: number) => void): boolean {
  const step = stepOf(event);
  if (step === null) return false;
  event.preventDefault();
  event.stopPropagation();
  const to = keys.indexOf(key) + step;
  if (to >= 0 && to < keys.length) move(keys.filter((one) => one !== key).toSpliced(to, 0, key), to);
  return true;
}

/** The keys that ask for the menu of a row. */
export const isMenuKey = ({ key, shiftKey }: KeyboardEvent): boolean => key === 'ContextMenu' || (shiftKey && key === 'F10');
