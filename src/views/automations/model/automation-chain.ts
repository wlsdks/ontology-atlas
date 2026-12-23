import {
  DEFAULT_RECHECK_LIMIT,
  DEFAULT_SERVICE_ROUND_LIMIT,
  MAX_RECHECK_LIMIT,
  type MapCheckSchedule,
  type RoundCadence,
  type RoundOnStale,
  type RoundRecord,
  type ScheduleRecord,
  cadenceFromMinutes,
  isValidClockTime,
  nextDueAt,
} from "@/entities/library-round";
import type { CadenceUnit } from "@/shared/ui/cadence-picker";

import { initialRoundDraft, newRoundId, placesOfDraft, roundRecordOf, type ServiceDraft } from "./round-draft";

/**
 * An automation drawn as three blocks, When → Do → Then, over the record kinds Atlas already runs.
 * The vocabulary is closed: a chain saves only when it is one of the records today's runner knows,
 * and it saves exactly that record, so a block can never grant an agent anything new.
 */

export type AutomationLane = "ontology" | "documents";
export type ChainSlot = "when" | "do" | "then";
export type WhenBlock = "schedule";
export type DoBlock = "checkSources" | "importService" | "recheckConcepts" | "reviewOntology" | "checkMap";
export type ThenBlock = "leaveForReview" | "writeDraft" | "markAccurate";
export type ChainBlock = WhenBlock | DoBlock | ThenBlock;

export interface AutomationChain {
  when: WhenBlock;
  do: DoBlock;
  then: ThenBlock;
}

export const CHAIN_SLOTS: readonly ChainSlot[] = ["when", "do", "then"];

export const SLOT_BLOCKS = {
  when: ["schedule"],
  do: ["checkSources", "importService", "recheckConcepts", "reviewOntology", "checkMap"],
  then: ["leaveForReview", "writeDraft", "markAccurate"],
} as const satisfies { when: readonly WhenBlock[]; do: readonly DoBlock[]; then: readonly ThenBlock[] };

/** Which record a Do → Then pair saves; a pair absent here is one no runner executes. */
const CHAIN_RECORDS: Partial<Record<`${DoBlock}>${ThenBlock}`, { kind: ScheduleRecord["kind"]; onStale?: RoundOnStale }>> = {
  "checkSources>leaveForReview": { kind: "consistency", onStale: "mark" },
  "checkSources>writeDraft": { kind: "consistency", onStale: "redraft" },
  "importService>writeDraft": { kind: "service" },
  "recheckConcepts>markAccurate": { kind: "recheck" },
  "reviewOntology>leaveForReview": { kind: "ontology" },
  "checkMap>leaveForReview": { kind: "mapCheck" },
};

export function chainRecordShape(step: DoBlock, then: ThenBlock): { kind: ScheduleRecord["kind"]; onStale?: RoundOnStale } | null {
  return CHAIN_RECORDS[`${step}>${then}`] ?? null;
}

export function defaultChain(lane: AutomationLane): AutomationChain {
  return chainStartingWith(lane === "ontology" ? "reviewOntology" : "checkSources");
}

/** What each lane can run, in the order the empty lane offers it. */
export const LANE_DO_BLOCKS = {
  ontology: ["recheckConcepts", "reviewOntology", "checkMap"],
  documents: ["checkSources", "importService"],
} as const satisfies Record<AutomationLane, readonly DoBlock[]>;

/** The words a block carries after `step`: a map check lists what it found in Review, every other run in Run history. */
export function blockWordsOf(block: ChainBlock, step: DoBlock): ChainBlock | "leaveInReview" {
  return block === "leaveForReview" && step === "checkMap" ? "leaveInReview" : block;
}

/** The chain a Do block starts on: itself and the first Then block that can follow it. */
export function chainStartingWith(step: DoBlock): AutomationChain {
  const then = SLOT_BLOCKS.then.find((block) => chainRecordShape(step, block) !== null)!;
  return { when: "schedule", do: step, then };
}

export type ChainChange = "commitsMarks" | "changesNothing" | "addsSourcesAndDrafts";

/** What a run of the chain a Do block starts on changes in the folder. */
export function startingChange(step: DoBlock): ChainChange {
  const { then } = chainStartingWith(step);
  return then === "markAccurate" ? "commitsMarks" : then === "writeDraft" ? "addsSourcesAndDrafts" : "changesNothing";
}

export const MAP_CHECK_CHAIN: AutomationChain = chainStartingWith("checkMap");

/** The chain a saved record reads as. A service record writes drafts whatever its stored stale action says. */
export function chainOfRecord(round: ScheduleRecord): AutomationChain {
  switch (round.kind) {
    case "consistency":
      return { when: "schedule", do: "checkSources", then: round.onStale === "mark" ? "leaveForReview" : "writeDraft" };
    case "service":
      return { when: "schedule", do: "importService", then: "writeDraft" };
    case "recheck":
      return { when: "schedule", do: "recheckConcepts", then: "markAccurate" };
    case "ontology":
      return { when: "schedule", do: "reviewOntology", then: "leaveForReview" };
    case "mapCheck":
      return MAP_CHECK_CHAIN;
  }
}

/** Every setting any block shows; the record keeps only what its blocks use. */
export interface AutomationSettings {
  /** `null` while the person has not typed one, so the name follows the Do block. */
  name: string | null;
  unit: CadenceUnit;
  minutes: number;
  time: string;
  weekdaysOnly: boolean;
  vaultPaths: string[];
  ownDocumentsOnly: boolean;
  services: ServiceDraft[];
  recheckLimitText: string;
  focus: string;
  /** The stored stale action of a service record, kept so re-saving it changes nothing. */
  serviceOnStale: RoundOnStale;
  /** Absent on a service record that never stored one; writing the default would ask this Mac again. */
  serviceLimit: number | undefined;
}

/** A new automation starts on its lane's cadence (six hours for the ontology, hourly for documents). */
export function settingsOfRecord(round: ScheduleRecord | null, lane: AutomationLane): AutomationSettings {
  const start = initialRoundDraft(round);
  const fresh = round === null && lane === "ontology";
  return {
    name: round?.name ?? null,
    unit: fresh ? "hours" : start.unit,
    minutes: fresh ? 360 : start.minutes,
    time: start.daily?.daily ?? "09:00",
    weekdaysOnly: start.daily?.weekdaysOnly ?? false,
    vaultPaths: [...start.vault.paths],
    ownDocumentsOnly: start.vault.ownDocumentsOnly === true,
    services: start.services,
    recheckLimitText: String(round?.kind === "recheck" ? round.limit ?? DEFAULT_RECHECK_LIMIT : DEFAULT_RECHECK_LIMIT),
    focus: round?.kind === "ontology" ? round.query ?? "" : "",
    serviceOnStale: round?.kind === "service" ? round.onStale ?? "redraft" : "redraft",
    serviceLimit: round?.kind === "service" ? round.limit : DEFAULT_SERVICE_ROUND_LIMIT,
  };
}

/** The cadence a new map check starts on: once a night. */
export const NIGHTLY: Pick<AutomationSettings, "unit" | "time" | "weekdaysOnly"> = { unit: "day", time: "03:00", weekdaysOnly: false };

export function settingsTimeValid(settings: AutomationSettings): boolean {
  return settings.unit !== "day" || isValidClockTime(settings.time);
}

export function settingsCadence(settings: AutomationSettings): RoundCadence {
  if (settings.unit !== "day") return cadenceFromMinutes(settings.minutes);
  return { daily: settingsTimeValid(settings) ? settings.time : "09:00", weekdaysOnly: settings.weekdaysOnly };
}

export function recheckLimitOf(settings: AutomationSettings): number | null {
  const text = settings.recheckLimitText.trim();
  const limit = Number(text);
  return /^\d+$/.test(text) && limit >= 1 && limit <= MAX_RECHECK_LIMIT ? limit : null;
}

/** Whether a run of this chain needs the coding agent; a map check and a source check that only lists run without one. */
export function chainNeedsAgent(chain: AutomationChain): boolean {
  return chain.do !== "checkMap" && !(chain.do === "checkSources" && chain.then === "leaveForReview");
}

type RecordProblem = { kind: "follow"; step: DoBlock; then: ThenBlock } | { kind: "noService" };
export type ChainProblem = RecordProblem | { kind: "noGit" };

/** What keeps the chain from being one of the records Atlas runs. */
function recordProblem(chain: AutomationChain, settings: AutomationSettings): RecordProblem | null {
  if (!chainRecordShape(chain.do, chain.then)) return { kind: "follow", step: chain.do, then: chain.then };
  if (chain.do === "importService" && settings.services.length === 0) return { kind: "noService" };
  return null;
}

/** What stops the chain from saving here: its record first, then a recheck outside a Git repository. */
export function chainProblem(chain: AutomationChain, settings: AutomationSettings, inRepository: boolean | null): ChainProblem | null {
  const problem = recordProblem(chain, settings);
  if (problem) return problem;
  return chain.do === "recheckConcepts" && inRepository === false ? { kind: "noGit" } : null;
}

/**
 * The record saving this chain writes: field for field, in the same key order, what the ontology
 * and document forms wrote, so an unchanged automation keeps its fingerprint and this Mac's allow.
 */
export function chainRecord({ chain, settings, round, name, now }: {
  chain: AutomationChain;
  settings: AutomationSettings;
  round: ScheduleRecord | null;
  name: string;
  now: Date;
}): ScheduleRecord | null {
  if (recordProblem(chain, settings)) return null;
  const shape = chainRecordShape(chain.do, chain.then)!;
  const cadence = settingsCadence(settings);
  if (shape.kind === "mapCheck") {
    const schedule: MapCheckSchedule = {
      id: round?.id ?? newRoundId(),
      name,
      kind: "mapCheck",
      cadence,
      enabled: round?.enabled ?? true,
      createdAt: round?.createdAt ?? now.toISOString(),
      nextDueAt: nextDueAt(cadence, now).toISOString(),
    };
    if (round?.lastPassAt) schedule.lastPassAt = round.lastPassAt;
    return schedule;
  }
  if (shape.kind === "ontology" || shape.kind === "recheck") {
    const recheck = shape.kind === "recheck";
    const limit = recheckLimitOf(settings);
    if (recheck && limit === null) return null;
    const record: RoundRecord = {
      id: round?.id ?? newRoundId(),
      name,
      kind: shape.kind,
      cadence,
      enabled: round?.enabled ?? true,
      query: recheck ? "" : settings.focus.trim(),
      createdAt: round?.createdAt ?? now.toISOString(),
      nextDueAt: nextDueAt(cadence, now).toISOString(),
    };
    if (recheck) record.limit = limit!;
    if (round?.lastPassAt) record.lastPassAt = round.lastPassAt;
    return record;
  }
  const services = shape.kind === "service" ? settings.services : [];
  return roundRecordOf({
    round,
    name,
    kind: shape.kind,
    cadence,
    places: placesOfDraft(settings.vaultPaths, settings.ownDocumentsOnly, services),
    onStale: shape.onStale ?? settings.serviceOnStale,
    services,
    limit: services.length > 0 ? settings.serviceLimit : undefined,
    now,
  });
}

export type PreviewKey = "checkSourcesReview" | "checkSourcesDraft" | "importDraft" | "reviewOntology" | "recheckMark" | "checkMapReview";

/** The "What will happen" sentence a valid chain reads as. */
export function chainPreviewKey(chain: AutomationChain): PreviewKey | null {
  if (!chainRecordShape(chain.do, chain.then)) return null;
  switch (chain.do) {
    case "checkSources":
      return chain.then === "leaveForReview" ? "checkSourcesReview" : "checkSourcesDraft";
    case "importService":
      return "importDraft";
    case "recheckConcepts":
      return "recheckMark";
    case "reviewOntology":
      return "reviewOntology";
    case "checkMap":
      return "checkMapReview";
  }
}

export function slotOfBlock(block: ChainBlock): ChainSlot {
  if (block === "schedule") return "when";
  return (SLOT_BLOCKS.do as readonly string[]).includes(block) ? "do" : "then";
}
