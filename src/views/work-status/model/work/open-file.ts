import { holdsCommandKey } from '@/shared/lib/keyboard/command-key';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

/** The one place that has the keyboard, as far as an open file is concerned. */
export type Keyboard = 'file' | 'terminal' | 'elsewhere';

/** A task's last read file. It keeps its mark in the panel after it closed. */
export interface TaskFile {
  path: string;
  isOpen: boolean;
}

/** What is known at one moment of the terminal a file stands over. */
export interface Look {
  keyboard: Keyboard;
  doesRest: boolean;
  /** What is typed there shows below the file. */
  isTypingInSight: boolean;
}

/** `look` is every moment nobody pressed anything for the file: a turn to the terminal, another state of the agent, another size. */
export type FileMoment = { is: 'press'; path: string } | { is: 'close' } | { is: 'enter' } | ({ is: 'look' } & Look);

/**
 * Whether the agent has finished, as far as Atlas knows: its answer ended after the last Enter. An answer that ended
 * before it, or a state nobody read, says nothing. A background job that ends can still wake the agent, which Atlas
 * learns seconds late; until then `rowsKept` leaves room for a question, and a terminal that moves by itself under
 * the file ends the rest (`useOpenFile`).
 */
export function rests(agent: Pick<RunningAgent, 'state' | 'line'> | null, enterAtMs: number | undefined): boolean {
  if (agent?.state !== 'finished' && agent?.state !== 'idle') return false;
  const { line } = agent;
  return line.kind === 'finished' && line.endedAtMs !== null && line.endedAtMs > (enterAtMs ?? -Infinity);
}

export const asks = (agent: Pick<RunningAgent, 'state'> | null): boolean => agent !== null && ['asks', 'waitingApproval', 'waitingAnswer'].includes(agent.state);

/** A file covers a terminal that has the keyboard only until Atlas knows that its agent could ask. */
const mayCover = ({ keyboard, doesRest, isTypingInSight }: Look): boolean => keyboard !== 'terminal' || (doesRest && isTypingInSight);

/** The same object where the moment changes nothing. */
export function fileAfter(file: TaskFile | null, moment: FileMoment): TaskFile | null {
  if (moment.is === 'press') return { path: moment.path, isOpen: true };
  if (!file?.isOpen || (moment.is === 'look' && mayCover(moment))) return file;
  return { ...file, isOpen: false };
}

/** `unread`: no changed file was opened since the agent last came to rest. */
export type Reading = 'unread' | 'open' | 'read';

export function readingOf({ isOpen, openedAtMs, turnEndedAtMs }: { isOpen: boolean; openedAtMs: number | null; turnEndedAtMs: number | null }): Reading {
  if (isOpen) return 'open';
  return openedAtMs !== null && openedAtMs > (turnEndedAtMs ?? -Infinity) ? 'read' : 'unread';
}

/** The file to go on with: the one last read while it is still among the changes, else the first. */
export const nextToRead = (paths: readonly string[], last: string | null): string | null =>
  last !== null && paths.includes(last) ? last : (paths[0] ?? null);

/** Where the keyboard goes as the person closes the file: a second Escape must not cancel a question. */
export const keyboardAfterClosing = (doesRest: boolean): 'terminal' | 'row' => (doesRest ? 'terminal' : 'row');

/** `up` and `down` move the line that is marked, `reach` marks more; the last three are about a note on it. */
export type FileKeyAct = 'close' | 'before' | 'after' | 'up' | 'down' | 'reach-up' | 'reach-down' | 'write' | 'remove' | 'send';

/** What a key does in the file; `null` leaves it to the browser. */
export function fileKeyAct({ key, repeat, altKey, ctrlKey, metaKey, shiftKey }: Pick<KeyboardEvent, 'key' | 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): FileKeyAct | null {
  if (key === 'Enter' && !altKey && !shiftKey && holdsCommandKey({ metaKey, ctrlKey }) && metaKey !== ctrlKey) return repeat ? null : 'send';
  if (altKey || ctrlKey || metaKey) return null;
  if (key === 'ArrowUp') return shiftKey ? 'reach-up' : 'up';
  if (key === 'ArrowDown') return shiftKey ? 'reach-down' : 'down';
  if (shiftKey) return null;
  if (key === 'Enter') return repeat ? null : 'write';
  if (key === 'Backspace' || key === 'Delete') return repeat ? null : 'remove';
  if (key === 'Escape') return repeat ? null : 'close';
  if (key === 'ArrowLeft') return 'before';
  return key === 'ArrowRight' ? 'after' : null;
}

/** The file before or after `path`; one that left the list is counted from the place `lastAt` it had. */
export function neighbourOf(paths: readonly string[], path: string, lastAt: number, to: 'before' | 'after'): string | null {
  const at = paths.indexOf(path);
  if (at >= 0) return paths[to === 'before' ? at - 1 : at + 1] ?? null;
  return paths[to === 'before' ? lastAt - 1 : lastAt] ?? null;
}
