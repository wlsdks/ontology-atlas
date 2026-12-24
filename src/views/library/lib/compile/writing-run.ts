import { useSyncExternalStore } from "react";

import type { LibraryWorkEvent } from "@/features/library";

/**
 * The run that writes pages from the sources it was sent, as the Sources home draws it. Like the
 * batch it lives for the app session, per folder, so a page left and opened again finds the run where
 * it is and, once it has ended, what it left. Nothing here is saved or sent.
 */
export interface WritingRun {
  /** Paths the request named, in the order sent; one that writes what an earlier run left keeps that run's. */
  sources: readonly string[];
  /** When the person pressed. */
  since: number;
  /** The agent has the request; until then it is still starting. */
  isTaken: boolean;
  /** Sources the agent began to read, and those it finished: several can be open at once. */
  reading: ReadonlySet<string>;
  read: ReadonlySet<string>;
  /** A write of a page began, so the agent is past reading. */
  hasWritten: boolean;
  /** What the agent last turned to; `asks` waits for the person, about a page when it names one. */
  now: { does: "reads" | "writes"; ref: string } | { does: "asks"; ref: string | null } | null;
  /** Pages whose write began and has not ended. */
  open: ReadonlySet<string>;
  /** Pages whose write the agent reported done. */
  landed: ReadonlySet<string>;
  /** Pages whose last write failed or was refused. */
  failed: ReadonlySet<string>;
  end: { how: "completed" | "cancelled" | "failed"; stopReason: string | null; at: number } | null;
}

const runs = new Map<string, WritingRun>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const readRun = (folder: string): WritingRun | null => runs.get(folder) ?? null;

function publish(folder: string, run: WritingRun | null): void {
  if (run) runs.set(folder, run);
  else runs.delete(folder);
  for (const listener of listeners) listener();
}

function change(folder: string, update: (run: WritingRun) => WritingRun): void {
  const run = readRun(folder);
  if (!run || run.end) return;
  const next = update(run);
  if (next !== run) publish(folder, next);
}

const NONE: ReadonlySet<string> = new Set();

export function beginWritingRun(folder: string, sources: readonly string[], since: number, isTaken = false): void {
  const last = readRun(folder);
  const goesOn = last?.end != null && sources.every((path) => last.sources.includes(path));
  publish(folder, {
    sources: goesOn ? last.sources : sources, landed: goesOn ? last.landed : NONE,
    since, isTaken, reading: NONE, read: NONE, hasWritten: false, now: null, open: NONE, failed: NONE, end: null,
  });
}

/** The agent took the request; one a lost connection had dropped is picked up again. */
export function takeWritingRun(folder: string, sources: readonly string[], since: number): void {
  const run = readRun(folder);
  if (!run || run.end) beginWritingRun(folder, sources, since, true);
  else publish(folder, { ...run, isTaken: true });
}

export function endWritingRun(folder: string, end: NonNullable<WritingRun["end"]>): void {
  change(folder, (run) => ({ ...run, end }));
}

/** The person moved on from an ended run, or the request was never sent. */
export function dropWritingRun(folder: string): void {
  if (readRun(folder)) publish(folder, null);
}

const including = (set: ReadonlySet<string>, value: string) => (set.has(value) ? set : new Set([...set, value]));
const excluding = (set: ReadonlySet<string>, value: string) => (set.has(value) ? new Set([...set].filter((other) => other !== value)) : set);

/** Pages only: the app's own files under `wiki/` and saved answers are not what this run was asked for. */
const isPageRef = (ref: string) => ref.startsWith("wiki/") && !ref.startsWith("wiki/_") && !ref.startsWith("wiki/answers/");

/** The question was answered, so nothing waits for the person any more. */
const resumed = (run: WritingRun): WritingRun => (run.now?.does === "asks" ? { ...run, now: null } : run);

/** A step the agent takes: reading a source, writing a page, or asking to. */
export function observeWritingWork(folder: string, event: LibraryWorkEvent | null): void {
  if (event?.phase !== "active" || event.kind !== "waiting") change(folder, resumed);
  if (!event || event.phase !== "active") return;
  const { target } = event;
  if (event.kind === "waiting" && !(target && isPageRef(target.ref))) {
    change(folder, (run) => (run.now?.does === "asks" && run.now.ref === null ? run : { ...run, now: { does: "asks", ref: null } }));
    return;
  }
  if (!target) return;
  const ref = target.ref.normalize("NFC");
  change(folder, (run) => {
    if (event.kind === "read") {
      return target.kind !== "source" || (run.now?.does === "reads" && run.now.ref === ref) ? run
        : { ...run, now: { does: "reads", ref }, reading: including(run.reading, ref) };
    }
    if ((event.kind !== "proposal" && event.kind !== "waiting") || !isPageRef(ref)) return run;
    const does = event.kind === "waiting" ? "asks" : "writes";
    if (run.now?.does === does && run.now.ref === ref && run.open.has(ref)) return run;
    return { ...run, now: { does, ref }, hasWritten: true, open: including(run.open, ref), failed: excluding(run.failed, ref) };
  });
}

/** A step that ended: a source read, or a page's write done or given up. */
export function observeWritingResult(folder: string, step: { kind: "read" | "write"; ref: string; isDone: boolean }): void {
  const ref = step.ref.normalize("NFC");
  change(folder, (run) => {
    if (step.kind === "read") return step.isDone ? { ...run, read: including(run.read, ref) } : run;
    if (!isPageRef(ref)) return run;
    return {
      ...run, hasWritten: true, open: excluding(run.open, ref),
      landed: step.isDone ? including(run.landed, ref) : run.landed,
      failed: step.isDone ? excluding(run.failed, ref) : including(run.failed, ref),
    };
  });
}

export function useWritingRun(folder: string): WritingRun | null {
  return useSyncExternalStore(subscribe, () => readRun(folder), () => null);
}
