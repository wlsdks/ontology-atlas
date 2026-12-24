import { renderHook } from "@testing-library/react";
import { NO_HEARTBEAT, heartbeatStatus } from "@/tests/helpers/agent-heartbeat";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MapAnalysisRecordState } from "@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record";
import { askWidestMappedShare } from "../../../../../tests/helpers/mapped-share-program";
import { waitFor } from "../../../../../tests/helpers/wait-for";

vi.mock("@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record", () => ({ widestMappedShare: askWidestMappedShare }));

import { useMapAnalysisChip } from "./use-map-analysis-chip";

const START_MS = Date.parse("2026-11-24T09:00:00.000Z");

/** The record as Rust reads it once one session's latest line, dated `atMs`, is written: read at the clock of that moment. */
const readAfterLine = (atMs: number, added: number): MapAnalysisRecordState => ({
  kind: "read",
  analyses: [
    {
      id: "terminal-session",
      number: 2,
      origin: "session",
      startedAt: new Date(atMs - 60_000).toISOString(),
      at: new Date(atMs).toISOString(),
      agent: "claude-code",
      sourceCommit: null,
      sourceDirty: null,
      abilities: { total: 100, offMap: 38 },
      share: { mapped: 62, total: 100, percent: 62 },
      areas: { total: 9, notMapped: 3 },
      concepts: { added, changed: 0, removed: 0 },
      sessions: 1,
    },
  ],
  newerLines: 0,
  readAtMs: Date.now(),
});

const idleAgent = NO_HEARTBEAT;
const workingAgent = heartbeatStatus();

/** The folder as the vault hook hands it over after a reread. */
const vaultWith = (mapAnalysisRecord: MapAnalysisRecordState, agentActivityStatus: object = idleAgent) => ({
  status: "loaded" as const,
  manifest: { docs: [{ slug: "storefront", frontmatter: { kind: "project" }, notMappedAreas: null }] },
  mapAnalysisRecord,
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
    const { rerender } = renderHook(
      ({ vault }) => {
        const model = useMapAnalysisChip(vault as unknown as Vault, null);
        painted.push(model?.pill.kind ?? "none");
        return model;
      },
      { initialProps: { vault: vaultWith(readAfterLine(START_MS - 1_000, 1)) } },
    );
    for (let write = 2; write <= 4; write += 1) {
      vi.setSystemTime(Date.now() + 120);
      rerender({ vault: vaultWith(readAfterLine(Date.now(), write)) });
    }
    expect(painted.every((kind) => kind === "running"), `painted ${painted.join(", ")}`).toBe(true);
  });
});

describe("the map analysis chip while a folder's first share is asked for", () => {
  const counted = (uncovered: number) => ({
    ...vaultWith(readAfterLine(Date.now() - 3 * 86_400_000, 1)),
    manifest: { docs: [{ slug: "storefront", frontmatter: { kind: "project" }, notMappedAreas: { abilitiesUncovered: uncovered, abilitiesTotal: 100 } }] },
  });

  it("is not settled until the note's share arrives, and keeps it while new counts are asked for", async () => {
    const { result, rerender } = renderHook(({ vault }) => useMapAnalysisChip(vault as unknown as Vault, "/vault"), { initialProps: { vault: counted(25) } });
    expect(result.current, "the record's older share is no answer while the note's own is asked for").toBeUndefined();
    await waitFor(() => expect(result.current?.share?.percent).toBe(75));
    rerender({ vault: counted(20) });
    expect(result.current?.share?.percent).toBe(75);
    await waitFor(() => expect(result.current?.share?.percent).toBe(80));
  });
});

describe("the map analysis chip before the first concept", () => {
  const emptyFolder = (agentActivityStatus: object) => ({
    ...vaultWith({ kind: "unreadable" }, agentActivityStatus),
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
    const record = readAfterLine(START_MS - 30_000, 5);
    const { result, rerender } = renderHook(
      ({ vault }) => useMapAnalysisChip(vault as unknown as Vault, null),
      { initialProps: { vault: vaultWith(record, workingAgent) } },
    );
    expect(result.current?.pill.kind).toBe("starting");
    vi.setSystemTime(START_MS + 5_000);
    rerender({ vault: vaultWith(record, idleAgent) });
    expect(result.current?.pill.kind, "read as analysing for ten minutes after the turn ended").toBe("full");
  });
});
