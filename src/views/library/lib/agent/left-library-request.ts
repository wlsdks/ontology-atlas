import { workRuns, type TurnRunDoor } from "@/features/work-run";
import type { LintFinding } from "@/features/library";
import type { LeftRequestEnd } from "@/widgets/agent-talk-panel";

import type { LibraryAgentOpeningRequest } from "../../ui/agent/LibraryAgentDock";
import { writingDoor } from "../turns/writing-door";

/** A door's request whose Library went before the agent took it, for the Library that opens meanwhile. */
export interface LeftLibraryRequest {
  request: LibraryAgentOpeningRequest;
  /** The findings a Fix is about, marked handled once its turn completes. */
  findings: readonly LintFinding[];
}

const left = new Map<string, LeftLibraryRequest>();

export function leftLibraryRequest(vaultRoot: string | null): LeftLibraryRequest | null {
  return vaultRoot === null ? null : left.get(vaultRoot) ?? null;
}

/**
 * What a request shows as once its Library is gone, or null for one that ends with it: it may be
 * sent there only where its turn may run on there, so a desk answer, a report and a refresh may not.
 */
export function leftLibraryDoor(kind: LibraryAgentOpeningRequest["kind"] | "typed"): TurnRunDoor | "check" | null {
  if (kind === "typed") return "typed";
  return kind === "lint" ? "check" : writingDoor(kind, false);
}

interface LeftLibraryRun {
  vaultRoot: string;
  folder: string;
  folderName: string;
  /** Not the turn's own: a panel that mounts now reports "no Stop" for that one. */
  owner: string;
  runtimeId: string;
  agent: string;
  door: TurnRunDoor | "check";
  /** The words of a typed request. */
  request: string;
  /** Null for a typed request, which its own panel holds. */
  opening: LeftLibraryRequest | null;
}

/** Keeps a request that goes on behind a running turn for a Library that opens before that turn ends. */
export function followLeftLibraryRequest({ vaultRoot, opening }: LeftLibraryRun): () => void {
  if (opening) left.set(vaultRoot, opening);
  return () => {
    left.delete(vaultRoot);
  };
}

/** Shows the waiting request on the app session's card until its turn starts and opens a run of its own. */
export function beginLeftLibraryRequest(
  { vaultRoot, door, opening, ...run }: LeftLibraryRun,
  { stop, unsent }: { stop: () => void; unsent: () => void },
): (end: LeftRequestEnd) => void {
  if (opening) left.set(vaultRoot, opening);
  const startedAt = Date.now();
  if (door === "check") {
    const id = workRuns.begin({ folder: run.folder, owner: run.owner, agent: run.agent, startedAt });
    workRuns.setStop(id, stop);
    return (end) => {
      left.delete(vaultRoot);
      if (end !== "started") workRuns.finish(id, { kind: end === "unsent" ? "failed" : "stopped" }, Date.now());
    };
  }
  const id = workRuns.beginTurn({ ...run, door, startedAt, waitsForAgent: true, stop: null });
  const card = `turn:${id}`;
  // A folder switch presses the same Stop, but nobody took the request back.
  workRuns.setTurnStop(id, () => {
    const entry = workRuns.read().runs.get(card);
    if (entry?.kind === "turn" && entry.run.switched) unsent();
    else stop();
  });
  return () => {
    left.delete(vaultRoot);
    workRuns.finishTurn(id, { outcome: "cancelled", events: [], vaultRoot }, Date.now());
    // Its words are for a turn that began, and this one did not.
    workRuns.closeRun(card);
  };
}
