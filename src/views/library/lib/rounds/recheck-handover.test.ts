import { describe, expect, it, vi } from "vitest";

import type { RoundPassEntry } from "@/entities/library-round";

import { runHandover, type HandoverPorts } from "./recheck-handover";
import type { RecheckPassResult } from "./recheck-pass";

const EMPTY = { sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0 };
const readOf = (slugs: string[], waiting: number, more: Partial<RecheckPassResult> = {}): RecheckPassResult => ({
  outcome: "rechecked", checked: slugs.length, agentTurns: 1, refused: [], called: [],
  recheck: { ...EMPTY, waiting, concepts: slugs.map((slug) => ({ slug, path: `${slug}.md`, outcome: "accurate", files: [], basis: `basis of ${slug}` })) }, ...more,
});

function handed(...results: (RecheckPassResult | Error)[]) {
  const recorded: RoundPassEntry[] = [];
  const parked: string[][] = [];
  const ports: HandoverPorts = {
    readNext: vi.fn(async (_id, known) => {
      parked.push([...known.keys()]);
      const next = results.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }),
    record: vi.fn(async (entry) => void recorded.push(entry)),
    isStopped: () => false,
    onProgress: vi.fn(),
  };
  return { ports, recorded, parked, run: (over: Partial<HandoverPorts> = {}) => runHandover({ ...ports, ...over }, { id: "h", name: "Review", answered: new Map([["before", "b"]]) }) };
}

describe("runHandover", () => {
  it("reads on until nothing waits, records each run as it ends and sends no concept twice", async () => {
    const { ports, recorded, parked, run } = handed(readOf(["a", "b"], 1), readOf(["c"], 0));
    await run();
    expect(recorded.map(({ id }) => id)).toEqual(["h-1", "h-2"]);
    expect(parked).toEqual([["before"], ["before", "a", "b"]]);
    expect(vi.mocked(ports.onProgress).mock.calls.map(([progress]) => progress)).toEqual([{ read: 2, left: 1 }, { read: 3, left: 0 }]);
  });

  it("ends at the first run that fails, and tells why", async () => {
    const { recorded, run } = handed(new Error("Git history could not be read"), readOf(["a"], 0));
    await run();
    expect(recorded).toMatchObject([{ id: "h-1", outcome: "failed", summary: "Git history could not be read" }]);
  });

  it("ends when a run takes nothing of what waits", async () => {
    const { ports, run } = handed(readOf([], 4), readOf(["a"], 0));
    await run();
    expect(ports.readNext).toHaveBeenCalledTimes(1);
  });

  it("leaves no line where there was nothing to read", async () => {
    const { recorded, run } = handed(readOf([], 0, { outcome: "held" }));
    await run();
    expect(recorded).toEqual([]);
  });

  it("starts no run once it is stopped", async () => {
    const { ports, run } = handed(readOf(["a"], 3), readOf(["b"], 2));
    let isStopped = false;
    await run({ isStopped: () => isStopped, record: async () => void (isStopped = true) });
    expect(ports.readNext).toHaveBeenCalledTimes(1);
  });
});
