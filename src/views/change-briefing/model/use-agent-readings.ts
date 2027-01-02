import { useMemo, useState } from 'react';

import { handoverRuns, isAnswerOfAgent, readingsOf, recheckBasis, type RecheckHandover, type RecheckReadingOfAgent, type SchedulesRunnerValue } from '@/features/library-rounds';
import type { RoundPassEntry } from '@/entities/library-round';
import type { StaleNote } from '@/shared/lib/open-vault/evidence-protocol';

import type { AgentReadings } from './review-queue';
import { useStaleNotes } from './use-stale-notes';

/** How long what the agent confirmed stays beside the questions. */
const CONFIRMED_STAY_MS = 7 * 24 * 60 * 60 * 1000;
const NO_PASSES: readonly RoundPassEntry[] = [];

export interface AgentReading extends AgentReadings {
  /** What handovers of the last days confirmed and nobody took back, in the order it was read. */
  confirmed: readonly RecheckReadingOfAgent[];
  handover: RecheckHandover | null;
  /** The last run of the last handover, when it did not end whole or passed something over. */
  cutShort: RoundPassEntry | null;
  /** How many the last handover read, when it ended whole and left some waiting for another press. */
  readSoFar: number | null;
  isRead: boolean;
}

/** Whether `reading` was made of the document and the code as `note` tells them now. */
const isOfNow = ({ concept }: RecheckReadingOfAgent, note: StaleNote | undefined) => note !== undefined && concept.basis === recheckBasis(note.commit, note.moved);

/** Of what recheck runs said, the part that still stands beside Review's questions. O(ledger + stale notes). */
export function standingReadings(passes: readonly RoundPassEntry[], notes: ReadonlyMap<string, StaleNote>, now: number): Pick<AgentReading, 'byDocument' | 'confirmed' | 'cutShort' | 'readSoFar' | 'leavesUnread'> {
  const readings = readingsOf(passes);
  const byDocument = new Map([...readings.values()].filter((reading) => isOfNow(reading, notes.get(reading.concept.slug))).map((reading) => [reading.concept.path, reading]));
  const handovers = handoverRuns(passes);
  const runs = new Set(handovers.map(({ id }) => id));
  const confirmed = [...readings.values()].filter((reading) => reading.concept.outcome === 'accurate' && !reading.isTakenBack && runs.has(reading.runId)
    && !notes.has(reading.concept.slug) && now - Date.parse(reading.readAt) < CONFIRMED_STAY_MS);
  const end = handovers.at(-1);
  const isCutShort = end !== undefined && (end.outcome === 'failed' || end.note === 'stopped' || Boolean(end.recheck?.hold) || (end.recheck?.skippedUncommitted ?? 0) > 0);
  const leavesWaiting = (end?.recheck?.waiting ?? 0) > 0;
  const readSoFar = leavesWaiting && !isCutShort ? end!.recheck!.concepts.filter(isAnswerOfAgent).length : null;
  return { byDocument, confirmed, cutShort: isCutShort ? end : null, readSoFar, leavesUnread: isCutShort || leavesWaiting };
}

/** What agents said of the open folder's concepts, from the run history alone. */
export function useAgentReadings(runner: SchedulesRunnerValue | null): AgentReading {
  const { notes, isRead: areNotesRead } = useStaleNotes(runner !== null && runner.storeStatus !== 'no-vault');
  const passes = runner?.ledger.status === 'read' ? runner.ledger.entries : NO_PASSES;
  const [now] = useState(() => Date.now());
  const standing = useMemo(() => standingReadings(passes, notes ?? new Map(), now), [notes, now, passes]);
  const handover = runner?.handover ?? null;
  const isRead = runner === null || runner.storeStatus === 'no-vault' || (runner.ledger.status !== 'reading' && areNotesRead);
  return useMemo(() => ({ ...standing, handover, leavesUnread: standing.leavesUnread || handover !== null, isRead }), [handover, isRead, standing]);
}
