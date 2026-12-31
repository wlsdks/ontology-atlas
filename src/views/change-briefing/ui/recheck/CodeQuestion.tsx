import { useMemo } from 'react';
import { useTranslations } from 'use-intl';
import { useLeftReason } from '@/features/library-rounds';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { TextPress } from '@/shared/ui/controls/text-press';
import type { DocumentAnswerMarks } from '@/widgets/docs-vault';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { useRecheckLines } from '../../model/use-recheck-lines';
import { editsOf, findingOf, type Question } from '../../model/review-queue';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { CitedEvidence, useEvidenceSentence } from './CitedEvidence';
import { DescriptionBesideCode } from './DescriptionBesideCode';
import { useCorrectedMarks } from './DocumentQuestion';
import { NewSinceCheck } from './NewSinceCheck';
import { questionOf } from './recheck-copy';
import { showNextEdit } from './use-asked-words';

/** The document's marks with the places the question is about: the changed ones, or all while none changed. */
function useMarks(docSlug: string | null, code: CitedCode | null, question: Question): DocumentAnswerMarks | null {
  const corrected = useCorrectedMarks(docSlug);
  return useMemo(() => {
    const places = code?.places ?? [];
    const changed = places.filter((place) => place.changed + place.added > 0);
    const cited = [...new Set((changed.length > 0 ? changed : places).map(({ path }) => `${path}:L`))];
    const named = findingOf(question)?.passage;
    const edits = editsOf(question);
    // Green words are the ones a press would write, and one that did not pass takes that press away from all.
    const isWithheld = edits.some(({ check }) => check !== 'holds');
    // The words an agent named say more exactly than the cited places what the question is about.
    if (named || edits.length > 0) return { ...corrected, ...(named ? { named } : {}), edits: corrected ? [] : edits.map((edit) => ({ ...edit, isWithheld })) };
    return cited.length === 0 ? corrected : { ...corrected, cited };
  }, [code, corrected, question]);
}

/** What an agent makes of the description, under its reason; the reason itself where it could not tell. */
function useFinding(question: Question): { heading: string | null; line: string | null } {
  const t = useTranslations('changeBriefing.review.reading');
  const leftReason = useLeftReason();
  const concept = findingOf(question);
  if (concept === null) return { heading: null, line: null };
  const reason = concept.reason ?? null;
  if (concept.outcome === 'left') return { heading: null, line: leftReason(concept) ?? reason ?? t('unsure') };
  const edits = editsOf(question);
  const agent = nameOfProgram('claude-code');
  const count = edits.length;
  const line = count === 0 ? t('wrongNoEdit', { agent })
    : edits.some(({ check }) => check === 'doubted') ? t('doubted', { agent, count })
    : edits.some(({ check }) => check === 'unchecked') ? t('unchecked', { agent, count })
    : t('wrong', { agent, count });
  return { heading: reason, line };
}

/** One description, asked about beside what changed in the code it was written from. */
export function CodeQuestion({ queue, board, code, isRead, isUnread, onRead, scrollKey }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; isRead: boolean; isUnread: boolean; onRead: (slug: string) => void; scrollKey: string }) {
  const t = useTranslations('changeBriefing.review');
  const question = queue.question!;
  const { key, row } = question;
  const citesLines = (code?.places.length ?? 0) > 0;
  const { isRead: areFilesRead } = useRecheckLines(isRead && !citesLines ? board.changesOf(row) : null);
  const evidence = useEvidenceSentence(row, code, isUnread);
  const marks = useMarks(row.docSlug, code, question);
  const finding = useFinding(question);
  const next = queue.beside(1);
  const isBusy = !isRead || !areFilesRead;
  return <DescriptionBesideCode
    testId="review-asks"
    scrollKey={scrollKey}
    docSlug={row.docSlug}
    heading={finding.heading ?? t(questionOf(row), { concept: row.name })}
    line={<>
      <span data-testid="review-evidence">{finding.line ?? (isRead ? evidence : null)}</span>
      {editsOf(question).length > 1 ? <TextPress data-testid="review-next-edit" onClick={showNextEdit}>{t('correction.nextPlace')}</TextPress> : null}
      {row.isNew ? <NewSinceCheck /> : null}
    </>}
    says={code?.says ?? row.summary ?? null}
    marks={marks}
    isMarked={editsOf(question).length > 0 || !!findingOf(question)?.passage}
    isBusy={isBusy}
    onRead={onRead}
    code={<CitedEvidence key={`evidence:${key}`} row={row} board={board} code={code} isRead={isRead} scrollKey={`${scrollKey}:code`} />}
    foot={<AnswerColumn question={question} heap={queue.heap!} board={board} code={code} isReading={isBusy} onSkip={next === null ? null : () => queue.choose(next.key)} onUndone={queue.choose} />}
  />;
}
