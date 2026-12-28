import { describe, expect, it, vi } from "vitest";

import type { AgentHere } from "@/shared/lib/git/use-agents-here";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import { actWaitOf, offerOver, offerWithoutStash } from "./branch-acts";

vi.mock("./set-aside", () => ({ CAN_SET_ASIDE: true }));

const session = (state: AgentHere["state"]): AgentHere => ({ state, worktreeId: "main" }) as AgentHere;
const status = (operation: string | null) => ({ operation }) as unknown as GitStatusResult;

describe("why Switch, Stash and Pop wait", () => {
  it.each([
    [[], null, false, null],
    [["open"], null, false, null],
    [["open", "waiting"], null, false, "agentWaits"],
    [["waiting", "working"], null, false, "agentWorks"],
    [["working"], "merge", true, "stopped"],
    [[], null, true, "busy"],
  ] as const)("%j, %s, busy %s: %s", (states, operation, isBusy, waits) => {
    expect(actWaitOf(states.map(session), status(operation), isBusy)).toBe(waits);
  });
});

describe("what a switch still offers", () => {
  const inWay = (more: object) => ({ kind: "in-way" as const, changed: [], new: [], ignored: [], ...more });

  it("is a stash alone where files are in the way, and nothing once Git ignores one", () => {
    expect(offerOver(inWay({ changed: ["a"], new: ["b"] }), { kind: "both" })).toEqual({ kind: "only-stash", files: ["a", "b"] });
    expect(offerOver(inWay({ changed: ["a"], ignored: ["c"] }), { kind: "both" })).toEqual({ kind: "nothing", files: ["c"], because: "ignored" });
  });

  it("is bringing them alone where a stash would not keep them, and nothing where both were refused, in either order", () => {
    const withoutStash = offerWithoutStash({ kind: "both" }, ["a"]);
    expect(withoutStash).toEqual({ kind: "only-bring", files: ["a"] });
    expect(offerOver(inWay({ changed: ["a"] }), withoutStash)).toEqual({ kind: "nothing", files: ["a"], because: "not-kept" });
    expect(offerWithoutStash({ kind: "only-stash", files: ["a"] }, ["a"])).toEqual({ kind: "nothing", files: ["a"], because: "not-kept" });
  });
});
