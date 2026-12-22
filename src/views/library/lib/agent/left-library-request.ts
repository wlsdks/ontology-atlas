import { workRuns, type TurnRunDoor } from "@/features/work-run";
import type { LintFinding } from "@/features/library";
import type { LeftRequestEnd } from "@/widgets/acp-chat-panel";

import type { LibraryAgentOpeningRequest } from "../../ui/agent/LibraryAgentDock";
import { writingDoor } from "../turns/writing-door";

/** A door's request whose Library went before the agent took it, for the Library that opens meanwhile. */
export interface LeftLibraryRequest {
  request: LibraryAgentOpeningRequest;
  /** The finding a Fix is about, marked handled once its turn completes. */
  finding: LintFinding | null;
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

/** Shows the waiting request on the app session's card until its turn starts and opens a run of its own. */
export function beginLeftLibraryRequest(
  { vaultRoot, door, opening, ...run }: LeftLibraryRun,
  stop: () => void,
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
  const id = workRuns.beginTurn({ ...run, door, startedAt });
  workRuns.setTurnStop(id, stop);
  return (end) => {
    left.delete(vaultRoot);
    workRuns.finishTurn(id, { outcome: end === "unsent" ? "failed" : "cancelled", events: [], vaultRoot }, Date.now());
  };
}
