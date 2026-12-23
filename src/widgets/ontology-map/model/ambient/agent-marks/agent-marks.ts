/**
 * What agents working on a folder leave on its concepts: where each one is, what it read lately and
 * what its last request changed. Reads pass, changes stay, and no mark outlives what it says.
 * Pure: the caller says which concepts a call names, and in what order things happened.
 */

export type AgentVerb = "reading" | "editing" | "adding" | "relating" | "unrelating" | "removing" | "renaming";

/** `itself`: the concept's own note or its own file; `inside`: something it holds, or a likeness to it. */
export type AgentChangeReach = "itself" | "inside";

export interface AgentChange {
  concept: string;
  reach: AgentChangeReach;
  /** Its place in the order of everything the folder heard, so opening the concept can come after it. */
  order: number;
}

export interface AgentCall {
  id: string;
  verb: AgentVerb;
  status: "open" | "done" | "failed";
  /** The concepts the map holds that the call names, in its order; null until the folder has answered. */
  places: readonly string[] | null;
  /** The name of the one file the call is about, for its tag. */
  file: string | null;
}

/** One agent's last request on a folder. */
export interface AgentTurn {
  agentId: string;
  agentName: string;
  turnId: string;
  /** `closing`: the agent is done, and what was really written is still being read back. */
  phase: "running" | "closing" | "ended";
  calls: readonly AgentCall[];
  changes: readonly AgentChange[];
  /** The call a permission request waits on. */
  waitingCallId: string | null;
  /** Nothing has been heard of the turn for so long that its last place no longer says where it is. */
  silent: boolean;
}

export interface AgentRing {
  agentId: string;
  /** Null while one agent works alone: then there is nobody to tell apart. */
  agentName: string | null;
  concept: string;
  state: "open" | "finished" | "waiting";
  callId: string;
  verb: AgentVerb;
  file: string | null;
  /** How many concepts the map holds that the call names. */
  count: number;
}

/** An open call that names several concepts. */
export interface AgentBurst {
  callId: string;
  places: readonly string[];
}

export interface AgentRun {
  agentId: string;
  agentName: string;
  turnId: string;
  phase: AgentTurn["phase"];
  /** The concepts this request changed, in the order it changed them. */
  changed: readonly string[];
  /** How many of its calls so far named a concept the map holds: how fast the agent moves. */
  mapped: number;
}

export interface AgentMarks {
  read: ReadonlyMap<string, "newest" | "earlier">;
  changed: ReadonlyMap<string, AgentChangeReach>;
  rings: readonly AgentRing[];
  bursts: readonly AgentBurst[];
  runs: readonly AgentRun[];
}

export const NO_AGENT_MARKS: AgentMarks = { read: new Map(), changed: new Map(), rings: [], bursts: [], runs: [] };

/** Marks of a longer past would turn a long turn's whole map white and say nothing. */
export const READ_KEPT_CALLS = 8;
/** More rings than this cannot be told apart; the agents past it are named elsewhere. */
export const AGENT_RINGS_MAX = 3;

const isMapped = (call: AgentCall): boolean => call.places !== null && call.places.length > 0;

function ringOf(turn: AgentTurn): AgentRing | null {
  if (turn.phase !== "running") return null;
  // A call whose files are still being looked up says nothing yet, so the ring stays where it was.
  const known = turn.calls.filter((call) => call.places !== null);
  const waiting = known.find((call) => call.id === turn.waitingCallId && isMapped(call));
  const open = waiting ?? known.findLast((call) => call.status === "open" && isMapped(call));
  const last = known.at(-1);
  const call = open ?? (last && isMapped(last) && !turn.silent ? last : null);
  if (!call) return null;
  return {
    agentId: turn.agentId,
    agentName: turn.agentName,
    concept: call.places![0]!,
    state: waiting ? "waiting" : open ? "open" : "finished",
    callId: call.id,
    verb: call.verb,
    file: call.file,
    count: call.places!.length,
  };
}

function addReads(read: Map<string, "newest" | "earlier">, turn: AgentTurn): void {
  if (turn.phase !== "running") return;
  const mapped = turn.calls.filter(isMapped);
  mapped.forEach((call, index) => {
    const startedAfter = mapped.length - 1 - index;
    if (call.status === "failed" || (call.status !== "open" && startedAfter >= READ_KEPT_CALLS)) return;
    for (const concept of call.places!) {
      if (startedAfter === 0) read.set(concept, "newest");
      else if (!read.has(concept)) read.set(concept, "earlier");
    }
  });
}

/** `openedAt`: when the person last opened each concept, in the same order the changes carry. */
export function agentMarksOf(turns: readonly AgentTurn[], openedAt: ReadonlyMap<string, number>): AgentMarks {
  const read = new Map<string, "newest" | "earlier">();
  const changed = new Map<string, AgentChangeReach>();
  const runs: AgentRun[] = [];
  const bursts: AgentBurst[] = [];
  const working = turns.filter((turn) => turn.phase === "running").length;
  for (const turn of turns) {
    addReads(read, turn);
    for (const change of turn.changes) {
      if (change.order <= (openedAt.get(change.concept) ?? -1)) continue;
      if (changed.get(change.concept) !== "itself") changed.set(change.concept, change.reach);
    }
    if (turn.phase === "running") {
      for (const call of turn.calls) if (call.status === "open" && call.places && call.places.length > 1) bursts.push({ callId: call.id, places: call.places });
    }
    runs.push({ agentId: turn.agentId, agentName: turn.agentName, turnId: turn.turnId, phase: turn.phase, changed: [...new Set(turn.changes.map((change) => change.concept))], mapped: turn.calls.filter(isMapped).length });
  }
  const rings = turns.flatMap((turn) => ringOf(turn) ?? []).slice(0, AGENT_RINGS_MAX);
  return { read, changed, rings: working > 1 ? rings : rings.map((ring) => ({ ...ring, agentName: null })), bursts, runs };
}
