import type { LibrarySourceRow } from "@/entities/docs-vault";
import { type ChangedSource, type RoundPassEntry, type RoundRecord, type RoundUndone, type StartedRun, roundPlaceLabels, roundPlaces } from "@/entities/library-round";
import { pageIdentity, passLedgerFacts } from "@/features/library-rounds";
import type { LastRun } from "@/shared/lib/desktop-shell/closed-window";

export type PassEntryStart = Pick<
  RoundPassEntry,
  "id" | "roundId" | "roundName" | "kind" | "startedAt" | "places" | "trigger"
>;

interface FinishedPassFacts {
  round: RoundRecord;
  start: PassEntryStart;
  endedAt: Date;
  check: Parameters<typeof passLedgerFacts>[0]["check"];
  changedSources?: ChangedSource[];
  refreshed: number;
  failed: boolean;
  /** Why the agent's turn failed, where it told. */
  error: string | null;
  written: readonly string[];
  refused: string[];
  called: string[];
  agentTurns: 0 | 1;
  answer: string | null;
  undone: RoundUndone[];
  leftAsIs: string[];
  stoppedByPerson: boolean;
  note: RoundPassEntry["note"];
}

/** The sources the check found changed, each with the pages resting on it. */
export function changedSourcesOf(
  staleSources: readonly string[],
  rows: readonly Pick<LibrarySourceRow, "path" | "reviewPages">[],
): ChangedSource[] {
  const pagesOf = new Map(rows.map((row) => [row.path, row.reviewPages ?? []] as const));
  return staleSources.map((path) => ({ path, pages: [...(pagesOf.get(path) ?? [])] }));
}

/** A page the pass restored or removed is not one it wrote, so it is left out of `written`. */
export function buildFinishedPassEntry(facts: FinishedPassFacts): RoundPassEntry {
  const putBack = new Set(
    facts.undone.filter((item) => item.action === "restored" || item.action === "removed").map((item) => pageIdentity(item.path)),
  );
  const kept = facts.written.filter((path) => !putBack.has(pageIdentity(path)));
  const { outcome, checked, stale } = passLedgerFacts({
    kind: facts.round.kind,
    check: facts.check,
    refreshed: facts.refreshed,
    failed: facts.failed || facts.undone.length > 0,
    written: kept,
    refused: facts.refused,
  });
  const entry: RoundPassEntry = {
    ...facts.start,
    endedAt: facts.endedAt.toISOString(),
    outcome,
    checked,
    stale,
    written: kept,
    refused: facts.refused,
    called: facts.called,
    agentTurns: facts.agentTurns,
    summary: facts.failed && !facts.stoppedByPerson ? facts.error ?? "" : facts.round.kind === "ontology" && !facts.failed ? facts.answer ?? "" : "",
  };
  if (facts.changedSources?.length) entry.changedSources = facts.changedSources;
  if (facts.undone.length > 0) entry.undone = facts.undone;
  if (facts.leftAsIs.length > 0) entry.leftAsIs = facts.leftAsIs;
  if (facts.stoppedByPerson) entry.note = "stopped";
  else if (facts.note) entry.note = facts.note;
  return entry;
}

export function buildFailedPassEntry(input: {
  start: PassEntryStart;
  endedAt: Date;
  error: unknown;
  stoppedByPerson: boolean;
}): RoundPassEntry {
  const entry: RoundPassEntry = {
    ...input.start,
    endedAt: input.endedAt.toISOString(),
    outcome: "failed",
    checked: 0,
    stale: [],
    written: [],
    refused: [],
    called: [],
    agentTurns: 0,
    summary: input.error instanceof Error ? input.error.message : String(input.error),
  };
  if (input.stoppedByPerson) entry.note = "stopped";
  return entry;
}

/** The line of a run that Atlas closed in the middle of. When it ended is not known, so it stands at its start. */
export function buildCutShortPassEntry(round: RoundRecord, started: StartedRun): RoundPassEntry {
  return {
    id: started.id,
    roundId: round.id,
    roundName: round.name,
    kind: round.kind,
    startedAt: started.at,
    endedAt: started.at,
    places: roundPlaceLabels(roundPlaces(round)),
    outcome: "failed",
    checked: 0,
    stale: [],
    written: [],
    refused: [],
    called: [],
    agentTurns: 1,
    summary: "",
    trigger: "clock",
    note: "cut-short",
  };
}

/** The wiki log line for a pass that wrote pages, or null when it wrote none; `created` is the paths no file stood at before it. */
export function buildWrittenPagesLogLine(
  round: RoundRecord,
  entry: RoundPassEntry,
  created: readonly string[],
): { at: string; kind: "compile"; summary: string; writer: string } | null {
  const pages = entry.written
    .filter((path) => path.startsWith("wiki/"))
    .map((path) => `${path.replace(/^wiki\//, "").replace(/\.md$/, "")} (${created.includes(path) ? "new" : "revised"})`);
  if (pages.length === 0) return null;
  const sources = round.kind === "consistency"
    ? (entry.changedSources ?? []).map(({ path }) => path).join(", ")
    : (round.connectorName ?? round.name);
  return {
    at: entry.endedAt,
    kind: "compile",
    summary: `${sources} → ${pages.join(", ")}`,
    writer: `round:${round.name}`,
  };
}

/** What Moru has to say of a run that ended, or nothing. */
export function runToTell({ id, roundName, note, outcome, stale, written }: RoundPassEntry): LastRun | null {
  if (note === "stopped" || !roundName) return null;
  const told = (result: LastRun["result"], count: number) => ({ id, name: roundName, result, count });
  if (outcome === "failed") return told("failed", 0);
  if (written.length > 0) return told("toRead", written.length);
  return outcome === "stale" && stale.length > 0 ? told("toCheck", stale.length) : null;
}
