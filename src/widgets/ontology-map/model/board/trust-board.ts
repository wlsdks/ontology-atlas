import type { HexEvidenceState } from "../../render/hex-board";

/**
 * The trust board's resting answer: whether each code feature's description still matches its
 * code. `matches` is the evidence walk's `current` (an agent recheck that still stands reads
 * current there), `changed` its `stale`, `unchecked` everything the walk did not compare.
 */
export type TileTrust = "matches" | "changed" | "unchecked";

export interface TrustTally {
  matches: number;
  changed: number;
  unchecked: number;
}

/** The most changed tiles numbered "check first". */
export const CHECK_FIRST_LIMIT = 5;

export function tileTrust(state: HexEvidenceState | undefined, measured: boolean): TileTrust {
  if (!measured || state === undefined || state === "unknown") return "unchecked";
  return state === "stale" ? "changed" : "matches";
}

/** A tile's trust as the board draws it: a domain or the project is never marked. */
export function trustOf(trust: ReadonlyMap<string, TileTrust>, tile: { id: string; kind: string }): TileTrust {
  return tile.kind === "capability" ? (trust.get(tile.id) ?? "unchecked") : "matches";
}

/** Each capability counted once under its state, so the three counts sum to the capability tiles. O(capabilities). */
export function tallyTrust(
  capabilityIds: readonly string[],
  evidence: ReadonlyMap<string, HexEvidenceState>,
  measured: boolean,
): TrustTally {
  const tally: TrustTally = { matches: 0, changed: 0, unchecked: 0 };
  for (const id of capabilityIds) tally[tileTrust(evidence.get(id), measured)] += 1;
  return tally;
}

/**
 * The changed capabilities to check first: most direct dependents first, ties by name, at most
 * `CHECK_FIRST_LIMIT`. Empty when nothing changed. O(c log c) for c changed capabilities.
 */
export function rankCheckFirst(
  capabilities: readonly { id: string; name: string }[],
  evidence: ReadonlyMap<string, HexEvidenceState>,
  measured: boolean,
  dependents: ReadonlyMap<string, number>,
): string[] {
  return capabilities
    .filter((capability) => tileTrust(evidence.get(capability.id), measured) === "changed")
    .map((capability) => ({ ...capability, dependents: dependents.get(capability.id) ?? 0 }))
    .sort((a, b) => b.dependents - a.dependents || a.name.localeCompare(b.name, "en") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, CHECK_FIRST_LIMIT)
    .map((capability) => capability.id);
}
