import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mapAnalysisRecordFromText } from "@/shared/lib/vault-document/map-analysis-record";
import { useMapAnalysisChip } from "./use-map-analysis-chip";

const START_MS = Date.parse("2026-11-24T09:00:00.000Z");

const line = (atMs: number, added: number) =>
  JSON.stringify({
    v: 1,
    analysis: "terminal-session",
    number: 2,
    session: "s1",
    origin: "session",
    startedAt: new Date(atMs - 60_000).toISOString(),
    at: new Date(atMs).toISOString(),
    agent: "claude-code",
    sourceCommit: null,
    sourceDirty: null,
    abilities: { total: 100, offMap: 38 },
    areas: { total: 9, notMapped: 3 },
    concepts: { added, changed: 0, removed: 0 },
  });

const idleAgent = { heartbeat: null, valid: false, stale: false };
const workingAgent = { heartbeat: { state: "editing" }, valid: true, stale: false };

/** The folder as the vault hook hands it over after a reread: the record read at the clock of that moment. */
const vaultWith = (text: string, agentActivityStatus: object = idleAgent) => ({
  status: "loaded" as const,
  manifest: { docs: [{ slug: "storefront", frontmatter: { kind: "project" }, notMappedAreas: null }] },
  mapAnalysisRecord: mapAnalysisRecordFromText(text),
  agentActivityStatus,
});
type Vault = Parameters<typeof useMapAnalysisChip>[0];

describe("the map analysis chip as an agent's lines arrive", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_MS);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders each arriving line against the time it was read, never a frame as settled", () => {
    const painted: string[] = [];
    let text = `${line(START_MS - 1_000, 1)}\n`;
    const { rerender } = renderHook(
      ({ vault }) => {
        const model = useMapAnalysisChip(vault as unknown as Vault, null);
        painted.push(model?.pill.kind ?? "none");
        return model;
      },
      { initialProps: { vault: vaultWith(text) } },
    );
    for (let write = 2; write <= 4; write += 1) {
      vi.setSystemTime(Date.now() + 120);
      text += `${line(Date.now(), write)}\n`;
      rerender({ vault: vaultWith(text) });
    }
    expect(painted.every((kind) => kind === "running"), `painted ${painted.join(", ")}`).toBe(true);
  });
});

describe("the map analysis chip before the first concept", () => {
  const emptyFolder = (agentActivityStatus: object) => ({
    ...vaultWith("", agentActivityStatus),
    manifest: { docs: [] },
  });

  it("says the code is being analyzed while an agent turn runs in a folder with no map yet", () => {
    const { result } = renderHook(() => useMapAnalysisChip(emptyFolder(workingAgent) as unknown as Vault, null));
    expect(result.current?.pill.kind).toBe("starting");
  });

  it("says nothing about analysis while a turn runs on a map that already holds a concept", () => {
    const notes = { ...emptyFolder(workingAgent), manifest: { docs: [{ slug: "idea", frontmatter: { kind: "project" } }] } };
    const { result } = renderHook(() => useMapAnalysisChip(notes as unknown as Vault, null));
    expect(result.current?.pill.kind).not.toBe("starting");
  });

  it("draws nothing in a folder with no map while no turn runs", () => {
    const { result } = renderHook(() => useMapAnalysisChip(emptyFolder(idleAgent) as unknown as Vault, null));
    expect(result.current).toBeNull();
  });
});

describe("the map analysis chip when an in-app turn ends", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_MS);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("settles as soon as the turn that wrote the last line is gone, since the app clears its heartbeat", () => {
    const text = `${line(START_MS - 30_000, 5)}\n`;
    const { result, rerender } = renderHook(
      ({ vault }) => useMapAnalysisChip(vault as unknown as Vault, null),
      { initialProps: { vault: vaultWith(text, workingAgent) } },
    );
    expect(result.current?.pill.kind).toBe("starting");
    vi.setSystemTime(START_MS + 5_000);
    rerender({ vault: vaultWith(text, idleAgent) });
    expect(result.current?.pill.kind, "read as analysing for ten minutes after the turn ended").toBe("full");
  });
});
