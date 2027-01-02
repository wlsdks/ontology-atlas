import { describe, expect, it, vi } from "vitest";

import type { RoundPassEntry } from "@/entities/library-round";

import { runHandover, type HandoverPorts } from "./recheck-handover";
import type { RecheckPassResult } from "./recheck-pass";

const readOf = (slugs: string[], waiting: number, more: Partial<RecheckPassResult> = {}): RecheckPassResult => ({
  outcome: "rechecked", checked: slugs.length, agentTurns: 1, refused: [], called: [],
  recheck: { sentBytes: 0, waiting, skippedUncommitted: 0, ignored: 0, concepts: slugs.map((slug) => ({ slug, path: `${slug}.md`, outcome: "accurate", files: [], basis: `basis of ${slug}` })) }, ...more,
});

function handed(readNext: HandoverPorts["readNext"]) {
  const recorded: RoundPassEntry[] = [];
  const ports: HandoverPorts = { readNext: vi.fn(readNext), record: async (entry) => void recorded.push(entry), isStopped: () => false };
  return { ports, recorded, run: () => runHandover(ports, { id: "h", name: "Review" }) };
}

describe("runHandover", () => {
  it("reads once, however many still wait", async () => {
    const { ports, recorded, run } = handed(async () => readOf(["a", "b"], 41));
    expect(await run()).toMatchObject({ id: "h", outcome: "rechecked", recheck: { waiting: 41 } });
    expect(ports.readNext).toHaveBeenCalledTimes(1);
    expect(recorded).toHaveLength(1);
  });

  it("keeps the marks under the run's own id while a second agent still reads", async () => {
    const { recorded, run } = handed(async (keep) => (await keep(readOf(["a"], 0)), readOf(["a", "b"], 0)));
    await run();
    expect(recorded.map(({ id, recheck }) => [id, recheck?.concepts.length])).toEqual([["h", 1], ["h", 2]]);
  });

  it("tells why a run failed", async () => {
    const { recorded, run } = handed(async () => { throw new Error("Git history could not be read"); });
    await run();
    expect(recorded).toMatchObject([{ id: "h", outcome: "failed", summary: "Git history could not be read" }]);
  });

  it("leaves no line where there was nothing to read", async () => {
    const { recorded, run } = handed(async () => readOf([], 0, { outcome: "held" }));
    expect(await run()).toBeNull();
    expect(recorded).toEqual([]);
  });
});
