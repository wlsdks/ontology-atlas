import { useId, useMemo, useRef } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { AnswerField, answerSendKey } from '@/features/question-answer';
import { cn } from '@/shared/lib/cn';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { Button, KeyMark } from '@/shared/ui';
import type { DocumentAnswerMarks } from '@/widgets/docs-vault';

import { conceptNameOf, forYouRowKey, type ForYouKeptRow } from '../../model/for-you-row';
import { settledDay } from '../../model/settled-day';
import type { LandedAnswer } from '../../model/kept-answers-store';
import { keptQuestionOf, type KeptAnswers } from '../../model/use-kept-answers';
import { DocumentBehind } from '../DocumentBehind';
import { useKeptAsk } from '../ForYouQueue';
import { ACT_LINK, KEYED, PRIMARY, SECONDARY, StageAsk, StageHead, StageItem, TERTIARY } from '../stage-parts';
import { FOOT, NextItem, Says } from './QuestionStage';

/** A document only the person decides: what is to decide stands over it with the field, and their words go in as typed. */
export function KeptStage({ row, answers, leaving, onLeaveField, onOpen, onNext }: {
  row: ForYouKeptRow;
  answers: KeptAnswers;
  leaving: boolean;
  onLeaveField: () => void;
  /** Opens the document, which is the way on when it could not be read here. */
  onOpen: () => void;
  /** Opens the next row; `null` on the last. */
  onNext: (() => void) | null;
}) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  const format = useFormatter();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const keptAsk = useKeptAsk()(row);
  const landed = answers.landedOf(row);
  const draft = answers.draftOf(row);
  const busy = answers.busyOf(row);
  const refused = answers.refusedOf(row);
  const question = keptQuestionOf(row);
  const title = landed?.question ?? (landed && row.note ? row.note : keptAsk);
  const others = question === null ? row.questions : row.questions.slice(1);
  const stamp = landed?.passage?.stamp ?? null;
  const day = stamp === null ? null : t('settled.on', { date: settledDay(format, stamp) });
  const struck = draft.trim() === '' ? null : t('kept.lineDone');
  const lifted = landed ? null : question;
  const marks = useMarks(lifted, struck, stamp, day);
  const next = onNext === null ? null : <span className="ml-auto flex-none"><NextItem onNext={onNext} /></span>;
  const refusal = refused === null ? null : <p role="alert" data-testid="for-you-kept-refused" className="basis-full break-keep text-body leading-body text-[color:var(--color-status-warning)]">{t(`kept.refused.${refused}`)}{refused === 'undoChanged' ? <> <button type="button" data-testid="for-you-open-document" className={ACT_LINK} onClick={onOpen}>{t('action.document')}</button></> : null}</p>;
  const sendKey = answerSendKey();
  const canWrite = !busy && row.document !== null && draft.trim() !== '';

  const stillAsks = row.questions.length > 0;
  const body = landed ? (
    <>
      <Landed landed={landed} />
      <div className={FOOT}>
        <Button variant="primary" size="md" data-testid="for-you-decided" className="flex-none" disabled={busy} onClick={() => answers.onDecided(row)}>{t('kept.decided')}</Button>
        <Button variant="outline" size="md" data-testid="for-you-undo" className="flex-none" disabled={busy} onClick={() => answers.onUndo(row)}>{t('undo')}</Button>
        {stillAsks ? <button type="button" data-testid="for-you-next-question" className={ACT_LINK} onClick={() => answers.onNextQuestion(row)}>{t('kept.nextQuestion')}</button> : null}
        {next}
        <Says under>{t('kept.decidedDoes', { open: stillAsks ? 'yes' : 'no' })}</Says>
        {refusal}
      </div>
    </>
  ) : (
    <>
      {others.length ? (
        <ul data-testid="for-you-others" className={cn('mt-3 flex flex-col gap-2 break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', SECONDARY)}>
          {others.map((each) => <li key={each.line}>{each.statement}</li>)}
        </ul>
      ) : null}
      {row.document === null ? <>
        {question === null && !row.note ? null : <p data-testid="for-you-unread" className={cn('mt-3 break-keep text-body leading-body', TERTIARY)}>{t('kept.unread')}</p>}
        <div className={FOOT}><Button variant="primary" size="md" className="flex-none" data-testid="for-you-action" onClick={onOpen}>{t('action.document')}</Button>{next}</div>
      </> : (
        <div data-testid="for-you-person" className="mt-3.5">
          <AnswerField
            ref={field}
            value={draft}
            onChange={(text) => answers.onDraft(row, text)}
            onSend={() => answers.onWrite(row)}
            onLeave={onLeaveField}
            canSend={canWrite}
            disabled={busy}
            label={tAnswer('answerLabel')}
            placeholder={tAnswer('answerPlaceholder')}
            size="page"
            describedBy={`${id}-writes`}
          />
          <div className={FOOT}>
            <Button variant="primary" size="md" className={KEYED} data-testid="for-you-record" title={t('answer.mark', { stamp: `(a person's answer, ${todayStamp()})` })} aria-keyshortcuts={sendKey.aria} aria-describedby={`${id}-writes`} disabled={!canWrite} onClick={() => answers.onWrite(row)}>
              {tAnswer('answerAction')}
              <KeyMark>{sendKey.mark}</KeyMark>
            </Button>
            <Says id={`${id}-writes`}>{t('kept.writes')}</Says>
            {next}
            {refusal}
          </div>
        </div>
      )}
    </>
  );
  return (
    <StageItem
      isDocument
      testId="for-you-sheet"
      scrollKey={leaving ? null : `for-you:item:${forYouRowKey(row)}`}
      behind={row.document === null ? null : <DocumentBehind slug={row.slug} name={conceptNameOf(row)} label={t('about.document')} answers={marks} />}
    >
      <StageHead kind="kept" isAnswered={landed !== null} name={t('asks', { name: conceptNameOf(row) })} />
      <StageAsk quiet={landed !== null}>{title}</StageAsk>
      {body}
    </StageItem>
  );
}

/** The question the item asks, and the answer marked with its day where it stands. */
function useMarks(asked: string | null, struck: string | null, stamp: string | null, day: string | null): DocumentAnswerMarks {
  return useMemo(() => ({
    question: asked === null ? null : { statement: asked, struck },
    settled: stamp !== null && day !== null ? new Map([[stamp, day]]) : undefined,
  }), [asked, day, stamp, struck]);
}

/** The words that went in, and whether the document read back holds them. */
function Landed({ landed: { typed, passage } }: { landed: LandedAnswer }) {
  const t = useTranslations('forYou');
  const isWritten = passage !== null;
  return (
    <div data-testid="for-you-landed" data-written={isWritten} className="motion-swap-in mt-3.5 grid gap-1 rounded-card bg-[color:var(--color-overlay-2)] px-4 py-3">
      <p role="status" className={cn('flex items-center gap-2 text-body leading-body', isWritten ? TERTIARY : cn('font-[var(--font-weight-emphasis)]', PRIMARY))}>
        {isWritten ? null : <span aria-hidden className="size-2 flex-none rounded-full bg-[color:var(--workshop-watch)]" />}
        {t(isWritten ? 'turn.written' : 'kept.unsure')}
      </p>
      <p data-testid="for-you-typed" className={cn('whitespace-pre-wrap break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', PRIMARY)}>{typed}</p>
    </div>
  );
}
