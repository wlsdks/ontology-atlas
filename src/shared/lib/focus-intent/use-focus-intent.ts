import { useEffect, useReducer, useState, type RefObject } from 'react';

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
  /** Forgets every waiting intent. */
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
 * Intents run in the order they were recorded; one that lands supersedes those recorded before it.
 * One that cannot land yet waits, and the person's next gesture (a key or a pointer press) drops it,
 * so focus never moves later than the action that asked for it. Nothing here runs on a timer.
 */
export function useFocusIntent(): FocusIntent {
  const [, rerender] = useReducer((tick: number) => tick + 1, 0);
  const [queue] = useState(() => new IntentQueue(rerender));
  useEffect(() => { queue.flush(); });
  useEffect(() => () => queue.cancel(), [queue]);
  return queue.api;
}

class IntentQueue {
  private readonly rerender: () => void;
  constructor(rerender: () => void) { this.rerender = rerender; }

  private pending: FocusIntentStep[] = [];
  private readonly targets = new Map<string, HTMLElement>();
  private readonly targetRefs = new Map<string, (element: HTMLElement | null) => void>();
  private listening = false;
  private readonly drop = () => this.cancel();

  readonly api: FocusIntent = {
    focus: (target, options = {}) => this.push(() => {
      const element = this.resolve(target);
      if (!element?.isConnected) return false;
      element.focus({ preventScroll: options.preventScroll });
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
          if (element) { this.targets.set(key, element); this.flush(); }
          else this.targets.delete(key);
        };
        this.targetRefs.set(key, ref);
      }
      return ref;
    },
    cancel: () => this.cancel(),
  };

  flush() {
    if (!this.pending.length) return;
    const steps = this.pending;
    this.pending = [];
    let waiting: FocusIntentStep[] = [];
    for (const step of steps) {
      if (step()) waiting = [];
      else waiting.push(step);
    }
    this.pending = [...waiting, ...this.pending];
    if (!this.pending.length) this.stopListening();
  }

  cancel() {
    this.pending = [];
    this.stopListening();
  }

  private push(step: FocusIntentStep) {
    this.pending.push(step);
    if (!this.listening && typeof window !== 'undefined') {
      window.addEventListener('keydown', this.drop, true);
      window.addEventListener('pointerdown', this.drop, true);
      this.listening = true;
    }
    this.rerender();
  }

  private stopListening() {
    if (!this.listening) return;
    window.removeEventListener('keydown', this.drop, true);
    window.removeEventListener('pointerdown', this.drop, true);
    this.listening = false;
  }

  private resolve(target: FocusIntentTarget): HTMLElement | null | undefined {
    if (typeof target === 'string') return this.targets.get(target);
    if (typeof target === 'function') return target();
    return target.current;
  }
}
