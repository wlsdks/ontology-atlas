import type { RoundPassEntry } from "@/entities/library-round";
import { RECHECK_HANDOVER_ROUND, handoverPassId } from "@/features/library-rounds";

import { buildRecheckPassEntry, type RecheckPassResult } from "./recheck-pass";
import { buildFailedPassEntry, type PassEntryStart } from "./round-pass-entry";

/** Concepts one agent reads before the person sees what it said of them. */
export const HANDOVER_BATCH = 10;

export interface HandoverPorts {
  /** One run over the next waiting concepts, none of `parked` among them; `keep` takes what it has once its marks are committed. */
  readNext(passId: string, parked: ReadonlyMap<string, string>, keep: (result: RecheckPassResult) => Promise<void>): Promise<RecheckPassResult>;
  /** Keeps the run in the history and shows it. A later entry of one id stands in place of the earlier. */
  record(entry: RoundPassEntry): Promise<void>;
  isStopped(): boolean;
  onProgress(progress: { read: number; left: number }): void;
}

/**
 * Has the agent read what waits, run after run, until nothing waits, one run fails or the person stops it.
 * No concept is sent twice, so one it gave no answer to stays for the person. Returns the runs, oldest first.
 */
export async function runHandover(ports: HandoverPorts, { id, name, settled }: { id: string; name: string; settled: ReadonlyMap<string, string> }): Promise<RoundPassEntry[]> {
  const parked = new Map(settled);
  const runs: RoundPassEntry[] = [];
  let read = 0;
  while (!ports.isStopped()) {
    const passId = handoverPassId(id, runs.length + 1);
    const start: PassEntryStart = { id: passId, roundId: RECHECK_HANDOVER_ROUND, roundName: name, kind: "recheck", startedAt: new Date().toISOString(), trigger: "manual" };
    let entry: RoundPassEntry;
    try {
      const result = await ports.readNext(passId, parked, (kept) => ports.record(buildRecheckPassEntry({ start, endedAt: new Date(), result: kept })));
      const hasNothingToTell = result.checked === 0 && result.outcome === "held" && !result.recheck.hold && (runs.length > 0 || result.recheck.skippedUncommitted === 0);
      if (hasNothingToTell) break;
      entry = buildRecheckPassEntry({ start, endedAt: new Date(), result });
    } catch (error) {
      entry = buildFailedPassEntry({ start, endedAt: new Date(), error, stoppedByPerson: ports.isStopped() });
    }
    runs.push(entry);
    await ports.record(entry);
    const { concepts = [], waiting = 0 } = entry.recheck ?? {};
    for (const { slug, basis } of concepts) if (basis) parked.set(slug, basis);
    read += concepts.length;
    ports.onProgress({ read, left: waiting });
    // A run that took nothing could read none of what waits, and the next would not either.
    if (entry.outcome !== "rechecked" || waiting === 0 || concepts.length === 0) break;
  }
  return runs;
}
