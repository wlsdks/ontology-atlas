import { useTranslations } from 'use-intl';

import { MAX_KEPT_FINDINGS } from '@/entities/library-round';
import type { MapCheckFigures, MapCheckNotes, MapCheckOutcomeFacts } from '@/features/library-rounds';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';

/** The wall time the check stops itself at (`src-tauri/crates/automations/src/map_check.rs`). */
const MAX_RUN_MINUTES = 5;

export interface MapCheckSentences {
  /** The outcome's word in the result column and the run history. */
  outcome: string;
  result: string;
  /** What the result leaves out or is measured from, one sentence each. */
  notes: string[];
  /** Git's own words for a failed check, for the Details under `result`. */
  raw?: string;
}

type CountedFacts = { kind: 'firstFound' | 'somethingNew' | 'nothingNew' | 'nothingFound'; notes: MapCheckNotes } & MapCheckFigures;

/** What one map check says of itself, in words that claim only what it compared. */
export function useMapCheckSentences(): (facts: MapCheckOutcomeFacts) => MapCheckSentences {
  const t = useTranslations('automations.mapCheck');
  const tOutcome = useTranslations('automations.outcome');
  const failureSentence = useFailureSentence();

  const countedResult = (facts: CountedFacts) => {
    const { compared: checked, newConcepts: fresh, foundConcepts } = facts;
    if (facts.kind === 'nothingFound') return t('nothingFound', { checked });
    if (foundConcepts === null) return t('manyFound', { checked, listed: facts.totalFindings });
    if (facts.kind === 'firstFound') return t('firstFound', { checked, listed: foundConcepts });
    if (!facts.newKnown) return t('newUnknown', { checked, listed: foundConcepts });
    return facts.kind === 'somethingNew' ? t('summary', { checked, fresh, listed: foundConcepts }) : t('nothingNew', { checked, listed: foundConcepts });
  };

  const countedNotes = ({ kind, compared, newKnown, totalFindings, notInReviewCount, notes }: CountedFacts) => [
    ...(notInReviewCount > 0 ? [t('notInReviewCount', { count: notInReviewCount })] : []),
    ...(notes.notDated > 0 ? [t('notDated', { count: notes.notDated })] : []),
    ...(notes.partlyListed ? [t('partlyListed')] : []),
    ...(notes.noCode && compared > 0 ? [t('noCode')] : []),
    // A long path can fill the result file before it holds `MAX_KEPT_FINDINGS`.
    ...(notes.tooMany ? [t('tooMany', { limit: Math.min(MAX_KEPT_FINDINGS, totalFindings - 1) })] : []),
    ...(notes.otherBranch !== null && newKnown && kind !== 'nothingFound' ? [t('otherBranch', { branch: notes.otherBranch })] : []),
  ];

  return (facts) => {
    switch (facts.kind) {
      case 'firstFound':
      case 'somethingNew':
      case 'nothingNew':
      case 'nothingFound':
        return { outcome: t('outcome'), result: countedResult(facts), notes: countedNotes(facts) };
      case 'nothingCompared':
        return { outcome: t('outcomeNotCompared'), result: t('nothingCompared'), notes: [] };
      case 'noGit':
        return { outcome: t('outcomeNotCompared'), result: t('noGit'), notes: [] };
      case 'stopped':
        return { outcome: t('outcomeStopped'), result: t('stopped'), notes: [] };
      case 'overTime':
        return { outcome: t('outcomeStopped'), result: t('overTime', { minutes: MAX_RUN_MINUTES }), notes: [] };
      case 'failedFolder':
        return { outcome: tOutcome('failed'), result: t('failed.folder'), notes: [] };
      case 'failedGit':
        return { outcome: tOutcome('failed'), result: failureSentence(facts.detail, t('failed.git'), 'other-program').sentence, notes: [], raw: facts.detail };
      case 'failedRecord':
        return { outcome: tOutcome('failed'), result: t('failed.record', { file: facts.file }), notes: [] };
      case 'failedRecordNewer':
        return { outcome: tOutcome('failed'), result: t('failed.recordNewer', { file: facts.file }), notes: [] };
    }
  };
}
