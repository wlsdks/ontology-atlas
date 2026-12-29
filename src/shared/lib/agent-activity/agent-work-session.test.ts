import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "@/shared/contract/vault";
import {
  AGENT_TASK_IDLE_MS,
  activeSession,
  deriveAgentWorkSessions,
  hasWrites,
} from "./agent-work-session";
import { entryWeight } from "./turn-changes";

const NOW = Date.parse("2026-08-01T12:00:00.000Z");

function entry(overrides: Partial<ActivityEntry> & { at: string }): ActivityEntry {
  return {
    tool: "add_concept",
    target: "capabilities/checkout",
    summary: "add_concept capability:capabilities/checkout",
    agent: "claude-code",
    why: null,
    ...overrides,
  };
}

const at = (msBeforeNow: number) => new Date(NOW - msBeforeNow).toISOString();

describe("deriveAgentWorkSessions", () => {
  it("an empty log has zero tasks", () => {
    expect(deriveAgentWorkSessions([], NOW)).toEqual([]);
  });

  it("the threshold lies between the longest silence measured inside a task and the one between two", () => {
    expect(AGENT_TASK_IDLE_MS).toBeGreaterThan(133_900);
    expect(AGENT_TASK_IDLE_MS).toBeLessThan(329_000);
  });

  it("a silence 1 ms over the threshold splits tasks (the boundary is inclusive)", () => {
    const base = 3 * AGENT_TASK_IDLE_MS;
    const onEdge = deriveAgentWorkSessions(
      [entry({ at: at(base) }), entry({ at: at(base - AGENT_TASK_IDLE_MS) })],
      NOW,
    );
    const pastEdge = deriveAgentWorkSessions(
      [entry({ at: at(base) }), entry({ at: at(base - AGENT_TASK_IDLE_MS - 1) })],
      NOW,
    );
    expect(onEdge).toHaveLength(1);
    expect(pastEdge).toHaveLength(2);
  });

  it("groups by time even when line order is shuffled", () => {
    const sessions = deriveAgentWorkSessions(
      [entry({ at: at(1_000) }), entry({ at: at(600_000) }), entry({ at: at(2_000) })],
      NOW,
    );
    expect(sessions).toHaveLength(2);
    expect(sessions[0].startAt).toBe(NOW - 600_000);
    expect(sessions[1].entries).toHaveLength(2);
  });

  it("counts branches by tool name, so rename is an edit rather than a delete plus an add", () => {
    const [session] = deriveAgentWorkSessions(
      [
        entry({ at: at(4_000), tool: "add_relation" }),
        entry({ at: at(3_000), tool: "rename_concept" }),
        entry({ at: at(2_000), tool: "delete_concept" }),
        entry({ at: at(1_000), tool: "remove_relation" }),
      ],
      NOW,
    );
    expect(session.counts).toEqual({ concepts: { added: 0, edited: 1, removed: 1 }, relations: { added: 1, edited: 0, removed: 1 } });
  });

  it("a batch line counts as many as the rows in its summary", () => {
    const [session] = deriveAgentWorkSessions(
      [entry({ at: at(1_000), tool: "add_concepts", target: "(batch)", summary: "add_concepts 46 rows written" })],
      NOW,
    );
    expect(session.counts.concepts.added).toBe(46);
    expect(session.entries).toHaveLength(1);
  });

  it("when the summary wording changes the count falls to 1 instead of breaking", () => {
    expect(
      entryWeight({
        at: at(0),
        tool: "add_concepts",
        target: "(batch)",
        summary: "add_concepts wrote 46 rows",
        agent: null,
        why: null,
      }),
    ).toBe(1);
  });

  it("the last target survives even when a batch comes after it", () => {
    const [session] = deriveAgentWorkSessions(
      [
        entry({ at: at(3_000), target: "domains/community" }),
        entry({ at: at(2_000), tool: "add_relations", target: "(batch)", summary: "add_relations 50 rows written" }),
      ],
      NOW,
    );
    expect(session.lastTarget).toBe("domains/community");
    expect(session.lastTool).toBe("add_relations");
  });

  it("a task remembers the agent that last named itself (null does not erase the name)", () => {
    const [session] = deriveAgentWorkSessions(
      [
        entry({ at: at(3_000), agent: "codex" }),
        // A line with neither a heartbeat nor a connect greeting: an absent
        // name must not erase the previous one.
        entry({ at: at(2_000), agent: null }),
      ],
      NOW,
    );
    expect(session.agent).toBe("codex");
  });

  it("a task that never heard a name has a null agent (whitespace is not a name)", () => {
    const [session] = deriveAgentWorkSessions(
      [entry({ at: at(2_000), agent: null }), entry({ at: at(1_000), agent: "  " })],
      NOW,
    );
    expect(session.agent).toBeNull();
  });

  it("the newer name on a later line wins, so the last agent wins when two share a folder", () => {
    const [session] = deriveAgentWorkSessions(
      [entry({ at: at(3_000), agent: "claude-code" }), entry({ at: at(1_000), agent: "codex" })],
      NOW,
    );
    expect(session.agent).toBe("codex");
  });

  it("a task is finished only once the quiet threshold has passed", () => {
    const running = deriveAgentWorkSessions([entry({ at: at(1_000) })], NOW);
    const finished = deriveAgentWorkSessions([entry({ at: at(AGENT_TASK_IDLE_MS + 1) })], NOW);
    expect(running[0].done).toBe(false);
    expect(activeSession(running)).toBe(running[0]);
    expect(finished[0].done).toBe(true);
    expect(activeSession(finished)).toBeNull();
  });

  it("the id is fixed by start time, so the same task keeps its id when lines are added before it", () => {
    const first = deriveAgentWorkSessions([entry({ at: at(2_000) })], NOW);
    const grown = deriveAgentWorkSessions(
      [entry({ at: at(900_000) }), entry({ at: at(2_000) })],
      NOW,
    );
    expect(grown[1].id).toBe(first[0].id);
  });
});

describe("hasWrites", () => {
  it("all zeros is false, since a zero-added, zero-edited, zero-deleted summary is not information", () => {
    const none = { added: 0, edited: 0, removed: 0 };
    expect(hasWrites({ concepts: none, relations: none })).toBe(false);
    expect(hasWrites({ concepts: none, relations: { ...none, removed: 1 } })).toBe(true);
  });
});
