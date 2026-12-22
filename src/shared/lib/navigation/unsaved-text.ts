import { useCallback, useEffect, useRef } from 'react';

/**
 * Which forms on screen hold text nothing else keeps. One question above every screen
 * (`src/app/router/LeaveQuestion.tsx`) asks before a move that would drop it, so a form only says that
 * it has such text. A form whose text returns on its own, such as the document editor's kept draft,
 * does not belong here.
 */
interface UnsavedText {
  /** Query keys whose change replaces the form on an unchanged path. */
  replacedBy: readonly string[];
}

const held = new Set<UnsavedText>();
const listeners = new Set<() => void>();

function changed(change: () => void) {
  change();
  for (const listener of [...listeners]) listener();
}

export function subscribeUnsavedText(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function hasUnsavedText(): boolean {
  return held.size > 0;
}

/** The person chose to leave it: the move they chose, and what it redirects to, asks nothing more. */
export function dropUnsavedText(): void {
  changed(() => held.clear());
}

let asked: { close: () => void; stay: (() => void) | undefined } | null = null;

/** The close waiting for the person's answer, for the one question above every screen. */
export function askedClose(): (() => void) | null {
  return asked?.close ?? null;
}

/**
 * Closes a surface that is no move of the router, such as a dialog over the map: at once with nothing
 * unsaved, else once the person answers the same question a move asks. `stay` hears that they kept the
 * text, or that a later question took this one's place.
 */
export function closeKeepingUnsavedText(close: () => void, stay?: () => void): void {
  if (held.size === 0) {
    close();
    return;
  }
  const replaced = asked;
  changed(() => (asked = { close, stay }));
  replaced?.stay?.();
}

/** Whether the person lets go of unsaved text for something that replaces every screen, such as another folder. */
export function leaveUnsavedText(): Promise<boolean> {
  return new Promise((answer) => closeKeepingUnsavedText(() => answer(true), () => answer(false)));
}

export function answerAskedClose(leave: boolean): void {
  const answered = asked;
  changed(() => (asked = null));
  if (!leave || !answered) {
    answered?.stay?.();
    return;
  }
  dropUnsavedText();
  answered.close();
}

export interface MoveEnd {
  pathname: string;
  search: object;
}

const samePath = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

/** Whether a move takes away a form that holds unsaved text: another path, or a query that names another form. */
export function moveDropsUnsavedText(from: MoveEnd, to: MoveEnd): boolean {
  if (held.size === 0) return false;
  if (!samePath(from.pathname, to.pathname)) return true;
  const value = (end: MoveEnd, key: string) => (end.search as Record<string, unknown>)[key];
  return [...held].some(({ replacedBy }) => replacedBy.some((key) => value(from, key) !== value(to, key)));
}

const NO_KEYS: readonly string[] = [];

/**
 * Says while `unsaved` that this form holds text a move would drop. Returns a function for the form to
 * call once its text is written, so the move that follows a save is not asked about. `replacedBy` must
 * be a constant outside the component.
 */
export function useUnsavedText(unsaved: boolean, replacedBy: readonly string[] = NO_KEYS): () => void {
  const entry = useRef<UnsavedText | null>(null);
  const release = useCallback(() => {
    const mine = entry.current;
    entry.current = null;
    if (mine && held.has(mine)) changed(() => held.delete(mine));
  }, []);
  useEffect(() => {
    if (!unsaved) return undefined;
    const mine: UnsavedText = { replacedBy };
    entry.current = mine;
    changed(() => held.add(mine));
    return release;
  }, [unsaved, replacedBy, release]);
  return release;
}
