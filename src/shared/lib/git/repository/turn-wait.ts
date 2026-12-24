import { useSyncExternalStore } from "react";

import type { Doing } from "@/shared/contract/git";
import { call } from "@/shared/lib/atlas-client/call";
import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";

/** A press that is done sooner says nothing of a wait. */
const FIRST_ASK_MS = 200;
const NEXT_ASK_MS = 1_000;

export interface TurnWait {
  waiting: readonly Doing[];
  /** `elsewhere` is a change of another part of Atlas, such as a fix. */
  behind: Doing | "elsewhere";
}

interface Presses {
  doing: Doing[];
  wait: TurnWait | null;
  next: CancelDelay;
}

const pressesOf = new Map<string, Presses>();
const watchers = new Set<() => void>();

function tell(presses: Presses, wait: TurnWait | null): void {
  if (JSON.stringify(presses.wait) === JSON.stringify(wait)) return;
  presses.wait = wait;
  for (const watcher of watchers) watcher();
}

function askAgain(vaultPath: string, presses: Presses, afterMs: number): void {
  presses.next = pollAgain(() => {
    void call("git_wait", { vaultPath }).then((reply) => {
      if (pressesOf.get(vaultPath) !== presses) return;
      if (reply.kind === "ok" && reply.value) {
        // Another window's press may wait too, and that is said there.
        const own = reply.value.waiting.filter(({ doing }) => presses.doing.includes(doing));
        const [first] = own;
        tell(presses, first ? { waiting: own.map(({ doing }) => doing), behind: first.behind ?? "elsewhere" } : null);
      }
      askAgain(vaultPath, presses, NEXT_ASK_MS);
    });
  }, afterMs);
}

/** Runs one change of a repository, and while it runs asks whether it has to wait for another. */
export async function inTurn<Answer>(vaultPath: string, doing: Doing, change: () => Promise<Answer>): Promise<Answer> {
  let presses = pressesOf.get(vaultPath);
  if (!presses) {
    presses = { doing: [], wait: null, next: () => {} };
    pressesOf.set(vaultPath, presses);
    askAgain(vaultPath, presses, FIRST_ASK_MS);
  }
  presses.doing.push(doing);
  try {
    return await change();
  } finally {
    presses.doing.splice(presses.doing.indexOf(doing), 1);
    if (presses.doing.length === 0) {
      presses.next();
      pressesOf.delete(vaultPath);
      tell(presses, null);
    }
  }
}

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** What the press under way in this folder waits for; `null` while nothing waits. */
export function useTurnWait(vaultPath: string | null): TurnWait | null {
  return useSyncExternalStore(watch, () => (vaultPath === null ? null : (pressesOf.get(vaultPath)?.wait ?? null)));
}
