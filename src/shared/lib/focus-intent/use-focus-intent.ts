import { useEffect, useLayoutEffect, useReducer, useState, type RefObject } from 'react';

import { focusWithoutTooltip } from './focus-without-tooltip';

/**
 * Where an intent lands: a key some element registers through `intent.target(key)`, a ref, or a
 * function that finds the element in the committed DOM (and may choose a fallback).
 */
export type FocusIntentTarget = string | RefObject<HTMLElement | null> | (() => HTMLElement | null | undefined);

export interface FocusIntentOptions {
  /** Passed to `focus()`. */
  preventScroll?: boolean;
  /** Scrolls the element into view once it has focus. */
  scroll?: ScrollIntoViewOptions;
}

/**
 * A DOM step that needs the DOM a state change renders. It runs after the commit and returns
 * whether it could act; `false` keeps it waiting for the next commit or a registered target.
 */
export type FocusIntentStep = () => boolean;

export interface FocusIntent {
  /** Moves focus to `target` once the state change recorded with it has rendered it. */
  focus(target: FocusIntentTarget, options?: FocusIntentOptions): void;
  /** Scrolls `target` into view once it is rendered, leaving focus where it is. */
  scroll(target: FocusIntentTarget, options?: ScrollIntoViewOptions): void;
  /** Runs a custom step after the commit: a scroll position to restore, a focus with conditions. */
  step(step: FocusIntentStep): void;
  /** A stable ref callback that registers an element under `key`; an intent waiting for it lands as it mounts. */
  target(key: string): (element: HTMLElement | null) => void;
  /** Forgets every intent this component recorded that has not landed. */
  cancel(): void;
}

/**
 * Focus and scroll that follow a state change, recorded with the change instead of deferred a frame.
 *
 * `requestAnimationFrame(() => ref.current?.focus())` guesses that the DOM the state change renders
 * exists one frame later; an N-frame retry loop guesses again. An intent waits for the event itself:
 * recording one re-renders the owner in the same batch as the change, and it is fulfilled after that
 * commit, once the effects of the commit (a closing dialog's own focus return among them) have run. A
 * target that mounts later, in a commit of its own, fulfils it from its ref callback.
 *
 * Intents run in the order they were recorded, across every component that records them: a page's
 * scroll restore recorded before its reader's scroll to a passage runs first, although React runs the
 * reader's effects before the page's. One that lands supersedes those recorded before it. One that
 * cannot land yet waits, and the person's next gesture (a key or a pointer press) drops it, so focus
 * never moves later than the action that asked for it. Nothing here runs on a timer.
 */
export function useFocusIntent(): FocusIntent {
  const [, rerender] = useReducer((tick: number) => tick + 1, 0);
  const [owner] = useState(() => new IntentOwner(rerender));
  /* Layout effects of a commit all run before its first passive effect: by then every owner that
     re-rendered has marked its intents, so the first flush sees them all, in the order recorded. */
  useLayoutEffect(() => { markCommitted(owner); });
  useEffect(() => { flush(); });
  useEffect(() => () => forget(owner), [owner]);
  return owner.api;
}

interface Entry { owner: IntentOwner; step: FocusIntentStep; committed: boolean }

/* One queue for the document: focus is one place, so the order intents were recorded in holds across owners. */
let entries: Entry[] = [];
let listening = false;
const dropAtGesture = () => { entries = []; stopListening(); };

function flush() {
  if (!entries.some(entry => entry.committed)) return;
  const current = entries;
  entries = [];
  let waiting: Entry[] = [];
  for (const entry of current) {
    if (!entry.committed || !entry.step()) waiting.push(entry);
    else waiting = waiting.filter(earlier => !earlier.committed);
  }
  entries = [...waiting, ...entries];
  if (!entries.length) stopListening();
}

function markCommitted(owner: IntentOwner) {
  for (const entry of entries) if (entry.owner === owner) entry.committed = true;
}

function forget(owner: IntentOwner) {
  entries = entries.filter(entry => entry.owner !== owner);
  if (!entries.length) stopListening();
}

function record(entry: Entry) {
  entries.push(entry);
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('keydown', dropAtGesture, true);
    window.addEventListener('pointerdown', dropAtGesture, true);
    listening = true;
  }
}

function stopListening() {
  if (!listening) return;
  window.removeEventListener('keydown', dropAtGesture, true);
  window.removeEventListener('pointerdown', dropAtGesture, true);
  listening = false;
}

class IntentOwner {
  private readonly rerender: () => void;
  private readonly targets = new Map<string, HTMLElement>();
  private readonly targetRefs = new Map<string, (element: HTMLElement | null) => void>();

  constructor(rerender: () => void) { this.rerender = rerender; }

  readonly api: FocusIntent = {
    focus: (target, options = {}) => this.push(() => {
      const element = this.resolve(target);
      if (!element?.isConnected) return false;
      focusWithoutTooltip(element, { preventScroll: options.preventScroll });
      if (element.ownerDocument.activeElement !== element) return false;
      if (options.scroll) element.scrollIntoView(options.scroll);
      return true;
    }),
    scroll: (target, options) => this.push(() => {
      const element = this.resolve(target);
      if (!element?.isConnected) return false;
      element.scrollIntoView(options);
      return true;
    }),
    step: step => this.push(step),
    target: key => {
      let ref = this.targetRefs.get(key);
      if (!ref) {
        ref = element => {
          if (element) { this.targets.set(key, element); flush(); }
          else this.targets.delete(key);
        };
        this.targetRefs.set(key, ref);
      }
      return ref;
    },
    cancel: () => forget(this),
  };

  private push(step: FocusIntentStep) {
    record({ owner: this, step, committed: false });
    this.rerender();
  }

  private resolve(target: FocusIntentTarget): HTMLElement | null | undefined {
    if (typeof target === 'string') return this.targets.get(target);
    if (typeof target === 'function') return target();
    return target.current;
  }
}
