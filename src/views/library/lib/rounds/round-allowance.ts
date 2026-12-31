import { isAllowedForLess, roundFingerprint, type ScheduleRecord } from "@/entities/library-round";
import type { MachineApprovals } from "@/shared/lib/connectors/machine-approvals";

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * Rounds this Mac has not allowed as they stand now, and the subset that was allowed before
 * their definition changed; a recheck, which commits, only where Atlas itself does more in it now, since
 * no folder may hand this Mac another one. An empty result is the shared `NO_IDS` set, so it keeps its identity.
 */
export function unallowedRoundIds(
  rounds: readonly ScheduleRecord[],
  approvals: Pick<MachineApprovals, "approves" | "allowed">,
  rootPath: string | null,
): { notAllowedHere: ReadonlySet<string>; changedSinceAllowed: ReadonlySet<string> } {
  const notAllowed = rounds
    .filter((round) => !approvals.approves("round", rootPath, round.id, roundFingerprint(round)));
  const changed = notAllowed.filter((round) => {
    const allowed = approvals.allowed("round", rootPath, round.id);
    return allowed !== null && (round.kind !== "recheck" || isAllowedForLess(round, allowed));
  });
  return {
    notAllowedHere: notAllowed.length > 0 ? new Set(notAllowed.map(({ id }) => id)) : NO_IDS,
    changedSinceAllowed: changed.length > 0 ? new Set(changed.map(({ id }) => id)) : NO_IDS,
  };
}
