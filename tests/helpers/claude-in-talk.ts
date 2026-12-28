import type { TalkWire } from '@/features/agent-talk/model/talk/talk-contract';
import type { Ended } from '@/shared/contract/task-asks';

import { standinTalk } from './standin-talk';

/** Terminals are named once for all tests of a file: the message box keeps what it knows of each. */
let terminals = 0;

/**
 * The person's own Claude Code over the stand-in talk, which takes up what it is told by itself: a
 * message at rest begins a turn, one that comes while it works waits for the end of that turn, and a
 * Stop ends it. What it does in a turn is the test's.
 */
export function claudeInTalk({ onAsked = () => {}, onAnswered = () => {}, refuses, asksToTrust = false }: { onAsked?: (text: string) => void; onAnswered?: (isAllowed: boolean) => void; refuses?: () => string | undefined; asksToTrust?: boolean } = {}) {
  const talk = standinTalk();
  const opening = new Map<string, string | null>();
  const ended = new Set<string>();
  let gate: (() => Promise<boolean>) | null = null;
  const asked: string[] = [];
  let asksToOpen = 0;
  let starting: { ends: Promise<void>; end: () => void } | null = null;
  let starts = 0;
  /** What it was started with, while it asks whether the folder is trusted: no hook runs before that. */
  let untrusted: string | null | undefined;
  let isWorking = false;
  let queued = 0;
  const takes = (text: string | null) => {
    // At its input line it tells that it is there, and of no turn.
    if (text === null) return talk.tell({ kind: 'heard', hears: 'yes', lastHeardAt: null });
    asked.push(text);
    onAsked(text);
    if (isWorking) {
      queued += 1;
      talk.waits(text);
      return;
    }
    isWorking = true;
    talk.begin(text);
  };
  const finish = (ended?: Ended) => {
    if (!isWorking) return;
    isWorking = false;
    talk.finish(ended);
    if (queued === 0) return;
    queued = 0;
    isWorking = true;
    talk.goOn();
  };
  const wire: TalkWire = {
    ...talk.wire,
    list: async (of) => {
      starts += 1;
      await starting?.ends;
      return talk.wire.list(of);
    },
    open: async (asked) => {
      asksToOpen += 1;
      const mayStart = gate === null || await gate();
      const why = mayStart ? refuses?.() : 'talk-open-did-not-start';
      terminals += 1;
      const terminal = `terminal-${terminals}`;
      talk.next.open ??= why === undefined ? { kind: 'opened', terminal, fixCommands: null, hand: { kind: 'none' }, standsIn: null } : { kind: 'refused', why };
      const opened = await talk.wire.open(asked);
      if (opened.kind === 'opened') opening.set(opened.terminal, asked.message);
      return opened;
    },
    read: (terminal, reader) => {
      const leave = talk.wire.read(terminal, reader);
      const message = opening.get(terminal);
      opening.delete(terminal);
      // The program has yet to start in the terminal, which may be ended before that.
      if (message !== undefined && asksToTrust) untrusted = message;
      else if (message !== undefined) setTimeout(() => { if (!ended.has(terminal)) takes(message); });
      return leave;
    },
    send: async (message) => {
      const became = await talk.wire.send(message);
      if (became.kind === 'entered') queueMicrotask(() => takes(message.text));
      return became;
    },
    stop: async (terminal) => {
      const became = await talk.wire.stop(terminal);
      queueMicrotask(() => finish({ kind: 'stopped' }));
      return became;
    },
    answer: async (ask, given) => {
      const became = await talk.wire.answer(ask, given);
      if (became !== 'done') return became;
      onAnswered(given.kind !== 'refuse');
      queueMicrotask(() => { if (isWorking) talk.tell({ kind: 'ask-over', id: ask }, { kind: 'stands', stands: 'works' }); });
      return became;
    },
    end: async (terminal) => {
      ended.add(terminal);
      isWorking = false;
      queued = 0;
      await talk.wire.end(terminal);
    },
  };
  return {
    /** The person says Yes to the folder in its terminal. */
    trusted: () => { if (untrusted !== undefined) takes(untrusted); untrusted = undefined; },
    talk, wire, finish,
    /** Every message it was given, in order. */
    asked,
    get isWorking() { return isWorking; },
    /** How often a terminal was asked for, whether or not one opened. */
    get asksToOpen() { return asksToOpen; },
    /** The program ends by itself, in a turn or at rest. */
    dies() {
      isWorking = false;
      queued = 0;
      talk.tell({ kind: 'stands', stands: 'ended' });
    },
    /** How often a panel read which conversations there are, which is how it starts. */
    get starts() { return starts; },
    /** Panels stay starting until `isReady`. */
    holdStarts() {
      let end = () => {};
      const ends = new Promise<void>((resolve) => { end = resolve; });
      starting = { ends, end };
    },
    isReady() {
      starting?.end();
      starting = null;
    },
    /** Lets a terminal open only once `mayStart` says whether it does. */
    hold(mayStart: () => Promise<boolean>) { gate = mayStart; },
  };
}
export type ClaudeInTalk = ReturnType<typeof claudeInTalk>;
