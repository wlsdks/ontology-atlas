import { createContext } from 'react';

import type { RowGlyph } from '@/widgets/work-monitor';


/** In characters, of what is passed on at once. Rust holds the same limit. */
export const LONGEST_PASSED = 2_000;

/** What another task does, as far as it decides whether words can stand in its input line. */
export type ReceiverIs = 'rests' | 'works' | 'asks';

/** Another task of the same project whose Claude Code can be heard. */
export interface Receiver {
  task: string;
  terminal: string;
  name: string;
  is: ReceiverIs;
  glyph: RowGlyph | null;
  account: string;
  /** The two accounts by their names, where the words would go to another one. */
  crosses: { from: string; to: string } | null;
}

/** Why the words do not stand there. `unknown`: nobody can tell whether they do. */
export type NotPassed = 'asks' | 'menu' | 'halfTyped' | 'busy' | 'ended' | 'line' | 'failed' | 'unknown';

/** An answer, or the part of it that is selected. */
export interface Passed {
  /** All of the answer as it was written, by which Rust knows what of a part is a secret. */
  text: string;
  part: string | null;
}

export interface Passing {
  project: string;
  /** Those that can take words first. */
  receivers: readonly Receiver[];
  /** `null` once the words stand in the receiver's line. The same `id` is typed once. Rust masks what may be a secret. */
  pass: (receiver: Receiver, words: { id: string } & Passed) => Promise<NotPassed | null>;
  openTask: (receiver: Receiver) => void;
}

/** `null` where no other task could take words. */
export const PassingContext = createContext<Passing | null>(null);

const WHY: Readonly<Record<string, NotPassed>> = {
  'talk-pass-agent-asks': 'asks',
  'talk-pass-menu-stands': 'menu',
  'talk-pass-half-typed': 'halfTyped',
  'talk-pass-just-typed': 'halfTyped',
  'talk-pass-busy': 'busy',
  'talk-pass-agent-gone': 'ended',
  'talk-pass-no-talk': 'ended',
  'talk-pass-line-not-found': 'line',
  'talk-pass-not-heard': 'line',
};
export const whyNotPassed = (code: string): NotPassed => WHY[code] ?? 'failed';

export const charactersOf = (text: string): number => [...text.trim()].length;

/** Who passed on the words that stand in a line, by the id they were typed under. The page alone holds it. */
export interface Sender {
  task: string;
  name: string;
}

export function createSenders() {
  let senders: ReadonlyMap<string, Sender> = new Map();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    of: (id: string): Sender | null => senders.get(id) ?? null,
    note(id: string, sender: Sender) {
      senders = new Map(senders).set(id, sender);
      listeners.forEach((listener) => listener());
    },
  };
}

export const senders = createSenders();
