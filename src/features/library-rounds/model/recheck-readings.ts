import type { RecheckConcept, RoundPassEntry } from '@/entities/library-round';

import { isAnswerOfAgent } from './recheck-selection';

/** The schedule id of a run Review started: no schedule has it, so the clock starts none. */
export const RECHECK_HANDOVER_ROUND = 'recheck-review';

/** A handover is several runs, each told by the ids of both. */
export const handoverPassId = (handoverId: string, batch: number) => `${handoverId}-${batch}`;
const handoverOf = ({ id }: RoundPassEntry) => id.slice(0, id.lastIndexOf('-'));

/** What an agent last said of a concept, and in which run. */
export interface RecheckReadingOfAgent {
  runId: string;
  readAt: string;
  concept: RecheckConcept;
  /** A person took its mark back, to look for themselves. */
  isTakenBack: boolean;
}

/** By slug, the last answer of any recheck. O(concepts of `entries`). */
export function readingsOf(entries: readonly RoundPassEntry[]): Map<string, RecheckReadingOfAgent> {
  const readings = new Map<string, RecheckReadingOfAgent>();
  for (const { id, endedAt, recheck } of entries) {
    if (!recheck) continue;
    if (recheck.undoOf) {
      const paths = new Set(recheck.undone);
      for (const [slug, reading] of readings) {
        if (reading.runId === recheck.undoOf && paths.has(reading.concept.path)) readings.set(slug, { ...reading, isTakenBack: true });
      }
      continue;
    }
    for (const concept of recheck.concepts.filter(isAnswerOfAgent)) readings.set(concept.slug, { runId: id, readAt: endedAt, concept, isTakenBack: false });
  }
  return readings;
}

/** The runs of the handover started last, oldest first. */
export function latestHandover(entries: readonly RoundPassEntry[]): RoundPassEntry[] {
  const runs = entries.filter((entry) => entry.roundId === RECHECK_HANDOVER_ROUND && !entry.recheck?.undoOf);
  const last = runs.at(-1);
  return last ? passesOfHandover(runs, handoverOf(last)) : [];
}

export function passesOfHandover(entries: readonly RoundPassEntry[], handoverId: string): RoundPassEntry[] {
  return entries.filter((entry) => entry.roundId === RECHECK_HANDOVER_ROUND && !entry.recheck?.undoOf && handoverOf(entry) === handoverId);
}
