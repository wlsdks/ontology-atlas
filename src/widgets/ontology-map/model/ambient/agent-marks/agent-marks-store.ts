import { useCallback, useSyncExternalStore } from "react";

import { NO_AGENT_MARKS, type AgentMarks } from "./agent-marks";

/**
 * The agents' marks of every folder this page has worked on, by the folder's path. It outlives the
 * screens that read it: a map left and opened again finds the marks at rest, and a folder left keeps
 * its own until the person comes back. Gone with the page.
 */
interface Held {
  marks: AgentMarks;
  /** What the marks say, so telling the same thing twice moves no screen. */
  said: string;
  /** When they last changed, on the clock frames are drawn by. */
  at: number;
}

const held = new Map<string, Held>();
const listeners = new Set<() => void>();

const said = (marks: AgentMarks): string => JSON.stringify([[...marks.read], [...marks.changed], marks.rings, marks.bursts, marks.runs]);

export function publishAgentMarks(folder: string, marks: AgentMarks, at: number): void {
  const now = said(marks);
  if ((held.get(folder)?.said ?? said(NO_AGENT_MARKS)) === now) return;
  held.set(folder, { marks, said: now, at });
  for (const listener of [...listeners]) listener();
}

export function readAgentMarks(folder: string | null): AgentMarks {
  return (folder === null ? undefined : held.get(folder)?.marks) ?? NO_AGENT_MARKS;
}

/** When the folder's marks last changed, in `performance.now()` time. */
export function agentMarksChangedAt(folder: string | null): number {
  return (folder === null ? undefined : held.get(folder)?.at) ?? 0;
}

export function subscribeToAgentMarks(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The marks agents have left on `folder`, for any screen that shows its concepts. */
export function useAgentMarks(folder: string | null): AgentMarks {
  const read = useCallback(() => readAgentMarks(folder), [folder]);
  return useSyncExternalStore(subscribeToAgentMarks, read, () => NO_AGENT_MARKS);
}
