import { describe, expect, it } from "vitest";

import { agentMarksOf, READ_KEPT_CALLS, type AgentCall, type AgentTurn } from "./agent-marks";

const call = (id: string, places: string[] | null, more: Partial<AgentCall> = {}): AgentCall => ({ id, verb: "reading", status: "done", places, file: null, ...more });
const turn = (calls: AgentCall[], more: Partial<AgentTurn> = {}): AgentTurn => ({
  agentId: "a", agentName: "Agent A", turnId: "t", phase: "running", calls, changes: [], waitingCallId: null, silent: false, ...more,
});
const marks = (...turns: AgentTurn[]) => agentMarksOf(turns, new Map());
const NOTHING_OPENED = new Map<string, number>();

describe("the ring", () => {
  it("stands on the newest call still open, then goes back to the next newest open one", () => {
    const first = call("1", ["x"], { status: "open" });
    expect(marks(turn([first, call("2", ["y"], { status: "open" })])).rings[0]).toMatchObject({ concept: "y", state: "open" });
    expect(marks(turn([first, call("2", ["y"])])).rings[0]).toMatchObject({ concept: "x", state: "open" });
  });

  it("says it was last there once every call has ended, until any call starts", () => {
    const read = call("1", ["x"]);
    expect(marks(turn([read])).rings[0]).toMatchObject({ concept: "x", state: "finished" });
    expect(marks(turn([read, call("2", [], { status: "open" })])).rings).toEqual([]);
    expect(marks(turn([read], { silent: true })).rings).toEqual([]);
    expect(marks(turn([read], { phase: "ended" })).rings).toEqual([]);
  });

  it("waits where the approval is asked, whatever else is open", () => {
    const calls = [call("1", ["x"], { status: "open", verb: "editing" }), call("2", ["y"], { status: "open" })];
    expect(marks(turn(calls, { waitingCallId: "1" })).rings[0]).toMatchObject({ concept: "x", state: "waiting", verb: "editing" });
  });

  it("stays where it was while a call's files are still being looked up", () => {
    expect(marks(turn([call("1", ["x"]), call("2", null, { status: "open" })])).rings[0]).toMatchObject({ concept: "x" });
  });

  it("is one per agent up to three, and names them only when there are two or more", () => {
    expect(marks(turn([call("1", ["x"])])).rings[0]!.agentName).toBeNull();
    const agents = ["a", "b", "c", "d"].map((agentId) => turn([call("1", [agentId])], { agentId, agentName: `Agent ${agentId}` }));
    expect(marks(...agents).rings.map((ring) => ring.agentName)).toEqual(["Agent a", "Agent b", "Agent c"]);
  });

  it("counts the concepts the map holds, not the ones the call named", () => {
    expect(marks(turn([call("1", ["x", "y"], { status: "open" })])).rings[0]!.count).toBe(2);
    expect(marks(turn([call("1", ["x", "y"], { status: "open" })])).bursts).toEqual([{ callId: "1", places: ["x", "y"] }]);
    expect(marks(turn([call("1", ["x", "y"])])).bursts).toEqual([]);
  });
});

describe("what was read", () => {
  it("is newest until the next mapped call starts, and a call with no place starts none", () => {
    expect(marks(turn([call("1", ["x"]), call("2", [])])).read).toEqual(new Map([["x", "newest"]]));
    expect(marks(turn([call("1", ["x"]), call("2", ["y"], { status: "open" })])).read).toEqual(new Map([["x", "earlier"], ["y", "newest"]]));
  });

  it("leaves once eight further mapped calls have started", () => {
    const calls = Array.from({ length: READ_KEPT_CALLS + 1 }, (_, i) => call(String(i), [`c${i}`]));
    expect(marks(turn(calls)).read.has("c0")).toBe(false);
    expect(marks(turn(calls)).read.has("c1")).toBe(true);
    expect(marks(turn(calls.slice(0, -1))).read.get("c0")).toBe("earlier");
  });

  it("goes with the turn", () => {
    expect(marks(turn([call("1", ["x"])], { phase: "closing" })).read.size).toBe(0);
  });

  it("a failed call lights nothing, and a place it shared keeps the light of the call before", () => {
    const { read } = marks(turn([call("1", ["x"]), call("2", ["x", "y"], { status: "failed" })]));
    expect(read).toEqual(new Map([["x", "earlier"]]));
  });
});

describe("what was changed", () => {
  const changes = [{ concept: "x", reach: "inside" as const, order: 1 }, { concept: "x", reach: "itself" as const, order: 2 }, { concept: "y", reach: "inside" as const, order: 3 }];

  it("stays after the turn, and a concept changed itself says so over something inside it", () => {
    expect(marks(turn([], { changes, phase: "ended" })).changed).toEqual(new Map([["x", "itself"], ["y", "inside"]]));
  });

  it("clears when the person opens the concept, until it is changed again", () => {
    const ended = turn([], { changes, phase: "ended" });
    expect([...agentMarksOf([ended], new Map([["x", 2]])).changed.keys()]).toEqual(["y"]);
    expect(agentMarksOf([ended], new Map([["x", 1]])).changed.get("x")).toBe("itself");
    expect(agentMarksOf([ended], NOTHING_OPENED).changed.size).toBe(2);
  });

  it("is told of the whole request, opened or not", () => {
    expect(agentMarksOf([turn([], { changes, phase: "ended" })], new Map([["x", 9]])).runs[0]!.changed).toEqual(["x", "y"]);
  });
});
