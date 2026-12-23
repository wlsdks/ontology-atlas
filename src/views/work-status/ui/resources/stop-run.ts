import { useSyncExternalStore } from 'react';

import { withoutName, withoutSteps } from '@/shared/lib/work-status/signals/session-registry';
import { stopServer, type ServerStop, type ServerStopOffer } from '@/shared/lib/work-status/tauri-work-status';

import type { PortLine } from './port-lines';

/** What the person is asked, as it stood when they pressed Stop server: later samples change none of it. */
export interface StopQuestion {
  line: PortLine;
  offer: ServerStopOffer;
  sessionNumber: number;
  /** The command the session was running. */
  step: string | null;
  /** A yes was given and Rust sent nothing: the question stands again, and a second yes is a new decision. */
  notStopped: boolean;
}

export interface StopAnswer {
  question: StopQuestion;
  outcome: ServerStop;
  atMs: number;
}

export interface StopRun {
  root: string;
  asked: StopQuestion | null;
  /** Rust stops one server at a time and may take six seconds. */
  stopping: StopQuestion | null;
  answers: readonly StopAnswer[];
}

/** An answer stands in its row this long; a server its session starts again within it is said to be back. */
export const ANSWER_STANDS_MS = 60_000;

const idle = (root: string): StopRun => ({ root, asked: null, stopping: null, answers: [] });

/** Whether the server is gone, whatever is known of its port. */
export const hasEnded = ({ status }: ServerStop): boolean => status === 'stopped' || status === 'endedUnchecked';

/**
 * What `answer` says of its row now that the row reads `line`, from a sample that began no earlier
 * than `begunAfterMs`; `null` once the row speaks for itself.
 */
export function standingOutcome({ question, outcome, atMs }: StopAnswer, line: PortLine | null, begunAfterMs: number | null, nowMs: number): ServerStop | null {
  if (nowMs - atMs >= ANSWER_STANDS_MS) return null;
  const sameServer = line?.offer?.id === question.offer.id;
  if (outcome.status === 'stopped') return line && !sameServer ? { status: 'again' } : outcome;
  if (outcome.status === 'endedUnchecked') return line && !sameServer ? null : outcome;
  if (outcome.status === 'sentUnchecked') {
    const isSeenSince = sameServer && begunAfterMs !== null && begunAfterMs >= atMs;
    return isSeenSince || (line && !sameServer) ? null : outcome;
  }
  if (outcome.status === 'stillRunning') return sameServer ? outcome : null;
  return outcome;
}

/** Kept beside the page: a stop goes on when the person looks at another tab, and its answer waits here. */
let run = idle('');
const listeners = new Set<() => void>();
const set = (next: StopRun) => {
  run = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => run;

/** What a row needs of a question once its yes is given: no command, no name of the program, its script or its folder, and of its session no name. */
const withoutWords = (question: StopQuestion): StopQuestion => ({
  ...question,
  line: { ...question.line, name: null, script: null, folder: null, session: question.line.session && withoutName(withoutSteps(question.line.session)) },
  step: null,
});

export function askToStop(root: string, question: StopQuestion): void {
  const current = run.root === root ? run : idle(root);
  if (current.stopping === null) set({ ...current, asked: question, answers: current.answers.filter(answer => answer.question.line.key !== question.line.key) });
}

export function leaveQuestion(): void {
  if (run.asked) set({ ...run, asked: null });
}

/** Forgets the question and what was answered; a stop already sent still gets its answer. */
export function forgetPorts(): void {
  if (run.asked || run.stopping || run.answers.length > 0) set({ ...run, asked: null, stopping: run.stopping && withoutWords(run.stopping), answers: [] });
}

/** Sends the yes to `question`, once, by the offer it was drawn from. */
export async function confirmStop(question: StopQuestion): Promise<void> {
  if (run.asked !== question) return;
  const { root } = run;
  set({ ...run, asked: null, stopping: question });
  let outcome: ServerStop | null;
  try {
    outcome = await stopServer(root, question.offer);
  } catch {
    // The call itself broke, so nobody knows what became of the server: the next sample shows it.
    if (run.stopping?.offer === question.offer) set({ ...run, stopping: null });
    return;
  }
  const { stopping } = run;
  if (stopping?.offer !== question.offer) return;
  if (outcome) set({ ...run, stopping: null, answers: [...run.answers, { question: withoutWords(question), outcome, atMs: Date.now() }] });
  else set({ ...run, stopping: null, asked: { ...stopping, notStopped: true } });
}

export function useStopRun(root: string): StopRun {
  const current = useSyncExternalStore(subscribe, read, read);
  return current.root === root ? current : idle(root);
}
