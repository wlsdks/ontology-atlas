import { describe, expect, it } from "vitest";

import type { RoundRecord, RoundUndone } from "@/entities/library-round";

import { buildFailedPassEntry, buildFinishedPassEntry, buildWrittenPagesLogLine, changedSourcesOf, type PassEntryStart, runToTell } from "./round-pass-entry";

const start: PassEntryStart = {
  id: "pass-1",
  roundId: "round-1",
  roundName: "Nightly",
  kind: "consistency",
  startedAt: "2026-11-22T01:00:00.000Z",
  places: ["vault"],
  trigger: "clock",
};
const endedAt = new Date("2026-11-22T01:05:00.000Z");
const round = { id: "round-1", name: "Nightly", kind: "consistency", connectorName: null } as unknown as RoundRecord;

const finished = (overrides: Partial<Parameters<typeof buildFinishedPassEntry>[0]> = {}) =>
  buildFinishedPassEntry({
    round,
    start,
    endedAt,
    check: { checked: 4, stalePages: ["wiki/a"], staleSources: ["sources/a.md"] } as never,
    refreshed: 0,
    failed: false,
    error: null,
    written: ["wiki/a.md"],
    refused: [],
    called: [],
    agentTurns: 1,
    answer: null,
    undone: [],
    leftAsIs: [],
    stoppedByPerson: false,
    note: undefined,
    ...overrides,
  });

describe("buildFinishedPassEntry", () => {
  it("records the pages written and counts the pass as redrafted", () => {
    const entry = finished();
    expect(entry).toMatchObject({ outcome: "redrafted", checked: 4, stale: ["wiki/a"], written: ["wiki/a.md"], endedAt: endedAt.toISOString() });
  });

  it("says why the agent's turn failed, and not where the person stopped it", () => {
    expect(finished({ failed: true, error: "round-over-time" })).toMatchObject({ outcome: "failed", summary: "round-over-time" });
    expect(finished({ failed: true, error: "round-over-time", stoppedByPerson: true })).toMatchObject({ summary: "", note: "stopped" });
  });

  it("names each changed source with the pages resting on it, and only when the check found one", () => {
    const changedSources = changedSourcesOf(["sources/a.md", "sources/b.md"], [
      { path: "sources/b.md", reviewPages: ["wiki/a", "wiki/b"] },
      { path: "sources/a.md", reviewPages: ["wiki/a"] },
      { path: "sources/asked-for.md", reviewPages: ["wiki/c"] },
    ]);
    expect(finished({ changedSources }).changedSources).toEqual([
      { path: "sources/a.md", pages: ["wiki/a"] },
      { path: "sources/b.md", pages: ["wiki/a", "wiki/b"] },
    ]);
    expect(finished({ changedSources: [] })).not.toHaveProperty("changedSources");
  });

  it("leaves a page the pass put back out of what it wrote and calls the pass failed", () => {
    const undone: RoundUndone[] = [{ path: "wiki/a.md", reason: "not-draft", action: "restored" }];
    const entry = finished({ undone });
    expect(entry.written).toEqual([]);
    expect(entry.outcome).toBe("failed");
    expect(entry.undone).toEqual(undone);
  });

  it("keeps a page whose undo failed among the written ones, because it is still on disk", () => {
    const entry = finished({ undone: [{ path: "wiki/a.md", reason: "unreadable", action: "failed" }] });
    expect(entry.written).toEqual(["wiki/a.md"]);
  });

  it("marks a pass the person stopped and lets that win over the agent note", () => {
    expect(finished({ stoppedByPerson: true, note: "no-agent" }).note).toBe("stopped");
    expect(finished({ note: "no-agent" }).note).toBe("no-agent");
    expect(finished().note).toBeUndefined();
  });

  it("carries the agent's answer as the summary only for a review that did not fail", () => {
    const ontology = { ...round, kind: "ontology" } as RoundRecord;
    expect(finished({ round: ontology, check: null, answer: "All consistent." }).summary).toBe("All consistent.");
    expect(finished({ round: ontology, check: null, answer: "All consistent.", failed: true }).summary).toBe("");
    expect(finished({ answer: "ignored" }).summary).toBe("");
  });
});

describe("buildFailedPassEntry", () => {
  it("reports the error message as the summary of a failed pass with nothing written", () => {
    expect(buildFailedPassEntry({ start, endedAt, error: new Error("no-manifest"), stoppedByPerson: false })).toMatchObject({
      outcome: "failed",
      summary: "no-manifest",
      written: [],
      agentTurns: 0,
    });
    expect(buildFailedPassEntry({ start, endedAt, error: "boom", stoppedByPerson: true })).toMatchObject({ summary: "boom", note: "stopped" });
  });
});

describe("buildWrittenPagesLogLine", () => {
  it("names the changed sources a consistency pass wrote from, and each revised page without its folder or extension", () => {
    const changedSources = changedSourcesOf(["sources/a.md", "sources/b.pdf"], [{ path: "sources/a.md", reviewPages: ["wiki/a"] }]);
    const entry = finished({ check: { checked: 4, stalePages: ["wiki/a"], staleSources: ["sources/a.md", "sources/b.pdf"] } as never, changedSources });
    expect(buildWrittenPagesLogLine(round, entry, [])).toEqual({
      at: endedAt.toISOString(),
      kind: "compile",
      summary: "sources/a.md, sources/b.pdf → a (revised)",
      writer: "round:Nightly",
    });
  });

  it("names the connector for a service pass", () => {
    const service = { ...round, kind: "service", connectorName: "Drive" } as RoundRecord;
    const entry = finished({ round: service, check: null, refreshed: 2 });
    expect(buildWrittenPagesLogLine(service, entry, [])?.summary).toBe("Drive → a (revised)");
  });

  it("writes no line when no wiki page was written", () => {
    expect(buildWrittenPagesLogLine(round, finished({ written: ["notes/x.md"] }), [])).toBeNull();
  });
});

describe("runToTell", () => {
  const ended = (change: Partial<ReturnType<typeof finished>>) => runToTell({ ...finished({ written: [] }), outcome: "held", stale: [], written: [], ...change });
  const told = { id: "pass-1", name: "Nightly" };

  it("names what a run leaves for the person, and nothing of one that found all well or that they stopped", () => {
    expect(ended({ outcome: "failed" })).toEqual({ ...told, result: "failed", count: 0 });
    expect(ended({ outcome: "stale", stale: ["wiki/a", "wiki/b"] })).toEqual({ ...told, result: "toCheck", count: 2 });
    expect(ended({ outcome: "redrafted", stale: ["wiki/a"], written: ["wiki/a.md"] })).toEqual({ ...told, result: "toRead", count: 1 });
    expect(ended({})).toBeNull();
    expect(ended({ outcome: "failed", note: "stopped" })).toBeNull();
  });
});
