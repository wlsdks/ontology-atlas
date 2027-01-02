import type { RoundPassEntry } from "@/entities/library-round";
import { RECHECK_HANDOVER_ROUND } from "@/features/library-rounds";

import { buildRecheckPassEntry, type RecheckPassResult } from "./recheck-pass";
import { buildFailedPassEntry, type PassEntryStart } from "./round-pass-entry";

export interface HandoverPorts {
  /** The one run over the next waiting concepts; `keep` takes what it has once its marks are committed. */
  readNext(keep: (result: RecheckPassResult) => Promise<void>): Promise<RecheckPassResult>;
  /** Keeps the run in the history and shows it. A later entry of one id stands in place of the earlier. */
  record(entry: RoundPassEntry): Promise<void>;
  isStopped(): boolean;
}

/** Has the agent read the next few of what waits, once: what is left waits for another press. `null` where nothing was there to read. */
export async function runHandover(ports: HandoverPorts, { id, name }: { id: string; name: string }): Promise<RoundPassEntry | null> {
  const start: PassEntryStart = { id, roundId: RECHECK_HANDOVER_ROUND, roundName: name, kind: "recheck", startedAt: new Date().toISOString(), trigger: "manual" };
  let entry: RoundPassEntry;
  try {
    const result = await ports.readNext((kept) => ports.record(buildRecheckPassEntry({ start, endedAt: new Date(), result: kept })));
    const hasNothingToTell = result.checked === 0 && result.outcome === "held" && !result.recheck.hold && result.recheck.skippedUncommitted === 0;
    if (hasNothingToTell) return null;
    entry = buildRecheckPassEntry({ start, endedAt: new Date(), result });
  } catch (error) {
    entry = buildFailedPassEntry({ start, endedAt: new Date(), error, stoppedByPerson: ports.isStopped() });
  }
  await ports.record(entry);
  return entry;
}
