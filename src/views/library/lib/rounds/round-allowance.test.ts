import { describe, expect, it } from "vitest";

import { parseMapCheckState, roundFingerprint, type MapCheckSchedule, type RoundRecord } from "@/entities/library-round";

import { unallowedRoundIds } from "./round-allowance";

const round = (id: string, query: string): RoundRecord =>
  ({ id, name: id, kind: "ontology", cadence: { every: "hour" }, enabled: true, createdAt: "2026-11-01T00:00:00.000Z", nextDueAt: "2026-11-22T00:00:00.000Z", query }) as RoundRecord;

function approvalsFor(allowedFingerprints: Record<string, string>) {
  return {
    allowed: (_subject: string, _folder: string | null, id: string) => allowedFingerprints[id] ?? null,
    approves: (_subject: string, _folder: string | null, id: string, fingerprint: string) => allowedFingerprints[id] === fingerprint,
  } as never;
}

describe("unallowedRoundIds", () => {
  it("separates a round never allowed from one allowed before its definition changed", () => {
    const fresh = round("fresh", "a");
    const edited = round("edited", "new query");
    const allowedAsIs = round("ok", "a");
    const approvals = approvalsFor({
      edited: roundFingerprint(round("edited", "old query")),
      ok: roundFingerprint(allowedAsIs),
    });
    const { notAllowedHere, changedSinceAllowed } = unallowedRoundIds([fresh, edited, allowedAsIs], approvals, "/vault");
    expect([...notAllowedHere]).toEqual(["fresh", "edited"]);
    expect([...changedSinceAllowed]).toEqual(["edited"]);
  });

  it("keeps a map check that arrived with the folder off until this computer allows it as it now reads", () => {
    const arrived: MapCheckSchedule = {
      id: "nightly", name: "Check the map every night", kind: "mapCheck", cadence: { daily: "03:00", weekdaysOnly: false },
      enabled: true, createdAt: "2026-12-16T00:00:00.000Z", nextDueAt: "2026-12-17T03:00:00.000Z",
    };
    const [schedule] = parseMapCheckState(JSON.stringify({ v: 1, rounds: [arrived] })).state.rounds;
    expect([...unallowedRoundIds([schedule!], approvalsFor({}), "/vault").notAllowedHere]).toEqual(["nightly"]);
    const allowed = approvalsFor({ nightly: roundFingerprint(arrived) });
    expect(unallowedRoundIds([schedule!], allowed, "/vault").notAllowedHere.size).toBe(0);
    for (const change of [{ cadence: { everyMinutes: 5 } }, { limit: 3 }, { query: "other" }, { places: [{ kind: "vault" as const, paths: ["x"] }] }]) {
      expect([...unallowedRoundIds([{ ...schedule!, ...change }], allowed, "/vault").changedSinceAllowed]).toEqual(["nightly"]);
    }
    // Nor does an allowance for another kind under the same id carry over.
    const other = approvalsFor({ nightly: roundFingerprint({ ...arrived, kind: "ontology" }) });
    expect([...unallowedRoundIds([schedule!], other, "/vault").notAllowedHere]).toEqual(["nightly"]);
  });

  it("lets a recheck be allowed again only where Atlas does more in it, never where the folder changed it", () => {
    const recheck = { ...round("nightly", "a"), kind: "recheck" as const };
    const before = roundFingerprint(recheck).replace('"v":2', '"v":1');
    const ids = (allowed: string) => {
      const { notAllowedHere, changedSinceAllowed } = unallowedRoundIds([recheck], approvalsFor({ nightly: allowed }), "/vault");
      return [[...notAllowedHere], [...changedSinceAllowed]];
    };
    expect(ids(roundFingerprint(recheck))).toEqual([[], []]);
    expect(ids(before)).toEqual([["nightly"], ["nightly"]]);
    expect(ids(before.replace('"query":"a"', '"query":"b"'))).toEqual([["nightly"], []]);
    expect([...unallowedRoundIds([recheck], approvalsFor({}), "/vault").changedSinceAllowed]).toEqual([]);
  });

  it("returns one shared empty set while every round is allowed", () => {
    const only = round("ok", "a");
    const approvals = approvalsFor({ ok: roundFingerprint(only) });
    const first = unallowedRoundIds([only], approvals, "/vault");
    const second = unallowedRoundIds([], approvals, "/vault");
    expect(first.notAllowedHere.size).toBe(0);
    expect(first.notAllowedHere).toBe(second.notAllowedHere);
    expect(first.changedSinceAllowed).toBe(second.changedSinceAllowed);
  });
});
