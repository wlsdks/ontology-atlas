import { type RoundLedger, type RoundRecord, type RoundStore, isRoundDue, nextDueAt } from "@/entities/library-round";

import { buildCutShortPassEntry } from "./round-pass-entry";

export type RunClaim = "mine" | "taken" | "unsaved";

/**
 * Marks a run as started and moves its schedule past it, in one write before its agent is asked. From
 * then on the run is spent, however it ends, so no later start of the app pays for it again. It is
 * `taken` when the file is no longer as `seen`: another copy of Atlas started or finished this run.
 */
export async function claimRun(store: Pick<RoundStore, "patch">, seen: RoundRecord, runId: string, now: Date): Promise<RunClaim> {
  let isMine = false;
  const written = await store.patch(seen.id, (current) => {
    isMine = current.started?.id === seen.started?.id && (isRoundDue(current, now) || !isRoundDue(seen, now));
    return isMine ? { started: { id: runId, at: now.toISOString() }, nextDueAt: nextDueAt(current.cadence, now).toISOString() } : {};
  });
  if (written.status !== "saved") return "unsaved";
  return isMine ? "mine" : "taken";
}

/**
 * Gives each run that Atlas closed in the middle of its ledger line, then takes its mark off. A run in
 * `underWay` is still ending in this page, which writes both itself. Returns how many marks it took off.
 */
export async function recordCutShort(
  store: Pick<RoundStore, "read" | "patch">,
  ledger: RoundLedger,
  underWay: ReadonlySet<string>,
): Promise<number> {
  const { state } = await store.read();
  const left = state.rounds.flatMap((round) => (round.started && !underWay.has(round.started.id) ? [{ round, started: round.started }] : []));
  if (left.length === 0) return 0;
  const told = new Set((await ledger.read()).passes.map((entry) => entry.id));
  for (const { round, started } of left) {
    if (!told.has(started.id)) await ledger.append(buildCutShortPassEntry(round, started));
    await store.patch(round.id, (current) => (current.started?.id === started.id ? { started: undefined } : {}));
  }
  return left.length;
}
