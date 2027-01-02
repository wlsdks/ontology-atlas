import { useCallback, useEffect, useId, useRef } from 'react';

import { goesOnAfterQuit } from '../desktop-shell/goes-on-after-quit';
import { agentsAfterQuitPreference } from '../preferences/agents-after-quit-preference';
import { holdsKeptWords, holdsPicturesOnly, holdWords, subscribeKeptWords } from './kept-words';
import { countRunningAgain, runningThings, runsSomething, subscribeRunning, thingsGoingOn } from './running-things';

/**
 * Which forms on screen hold text nothing else keeps. One question above every screen
 * (`src/app/router/LeaveQuestion.tsx`) asks before a move that would drop it, so a form only says that
 * it has such text. A form whose text returns on its own, such as the document editor's kept draft,
 * does not belong here.
 */
interface UnsavedText {
  /** Query keys whose change replaces the form on an unchanged path. */
  replacedBy: readonly string[];
  /** Shows the form again when it is out of sight; called once the person chose to stay with its text. */
  resume?: () => void;
  /** Drops the copy of this text that outlives the app; null when none was kept. */
  letGo: () => (() => void) | null;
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
  const dropped = [...held];
  changed(() => held.clear());
  for (const { letGo } of dropped) letGo()?.();
}

/** The person stayed with the text a move would have dropped: a form out of sight comes back. */
export function resumeUnsavedText(): void {
  for (const { resume } of [...held]) resume?.();
}

/** Whether ending the app loses words: unsaved text on screen, or words kept only until the app ends. */
export function endingLosesWords(): boolean {
  return losesForm() || holdsKeptWords();
}

const losesForm = (): boolean => [...held].some(({ letGo }) => letGo() === null);

/** Whether of all that is typed only pasted pictures would go: the text beside them is kept. */
export function endingLosesOnlyPictures(): boolean {
  return !losesForm() && holdsPicturesOnly();
}

/** Whether the person is asked at a quit what becomes of the agents. */
export const asksAboutAgents = (): boolean => goesOnAfterQuit() && agentsAfterQuitPreference.read() === 'ask' && thingsGoingOn().length > 0;

/** Whether the app may not end without a question: words would go, or something that runs in it would stop. */
export function endingAsks(ending: AppEnding): boolean {
  const { terminals, chats, notKept } = runningThings();
  if (endingLosesWords() || chats + notKept > 0) return true;
  return goesOnAfterQuit() ? ending === 'quit' && asksAboutAgents() : terminals > 0;
}

export function subscribeEndingAsks(listener: () => void): () => void {
  const stops = [subscribeUnsavedText(listener), subscribeKeptWords(listener), subscribeRunning(listener), agentsAfterQuitPreference.subscribe(listener)];
  return () => stops.forEach((stop) => stop());
}

/**
 * Says while `typed` that this field holds words the app's end would drop. For a field a move closes
 * without a question, or that stays mounted through one; a form a move must ask about uses `useUnsavedText`.
 */
export function useTypedWords(typed: boolean): void {
  const key = useId();
  useEffect(() => {
    holdWords(key, typed);
    return () => holdWords(key, false);
  }, [key, typed]);
}

/** The two ways the app ends from inside it: for good, or to start again on a new version. */
export type AppEnding = 'quit' | 'restart';

let asked: { close: () => void; stay: (() => void) | undefined; ending: AppEnding | null } | null = null;

/** The close waiting for the person's answer, for the one question above every screen. */
export function askedClose(): (() => void) | null {
  return asked?.close ?? null;
}

/** How the app ends if the person leaves, or null when the question is about a move or a dialog. */
export function askedEnding(): AppEnding | null {
  return asked?.ending ?? null;
}

function ask(question: NonNullable<typeof asked>): void {
  const replaced = asked;
  changed(() => (asked = question));
  replaced?.stay?.();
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
  ask({ close, stay, ending: null });
}

/** Ends the app: at once with nothing to lose or stop, else once the person answers the same question. */
export function endAsking(ending: AppEnding, end: () => void, stay?: () => void): void {
  const decide = () => (endingAsks(ending) ? ask({ close: end, stay, ending }) : end());
  if (runsSomething()) void countRunningAgain().then(decide);
  else decide();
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
  // Words stay where they are until the app is really gone, so an end that fails loses nothing.
  if (!answered.ending) dropUnsavedText();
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
 * be a constant outside the component. `resume` is for a form that can hold text while closed, and
 * `letGo` for one whose text is stored: the app may end without a question, and leaving drops the copy.
 */
export function useUnsavedText(unsaved: boolean, replacedBy: readonly string[] = NO_KEYS, { resume, letGo }: { resume?: () => void; letGo?: () => void } = {}): () => void {
  const entry = useRef<UnsavedText | null>(null);
  const now = useRef({ resume, letGo });
  useEffect(() => {
    now.current = { resume, letGo };
  }, [letGo, resume]);
  const release = useCallback(() => {
    const mine = entry.current;
    entry.current = null;
    if (mine && held.has(mine)) changed(() => held.delete(mine));
  }, []);
  useEffect(() => {
    if (!unsaved) return undefined;
    const mine: UnsavedText = { replacedBy, resume: () => now.current.resume?.(), letGo: () => now.current.letGo ?? null };
    entry.current = mine;
    changed(() => held.add(mine));
    return release;
  }, [unsaved, replacedBy, release]);
  return release;
}
