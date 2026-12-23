import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { answerDiff } from '@/features/question-answer';
import { cn } from '@/shared/lib/cn';
import { todayStamp } from '@/shared/lib/organization/today-stamp';

import type { ForYouQuestionRow } from '../../model/for-you-row';
import { STAMP } from '../DocumentText';
import { PRIMARY, TERTIARY } from '../stage-parts';

/** One line of a change: its sign, where it stands in the document, its text, and under that its condition. */
export function ChangeLine({ sign, where, under, children }: { sign: '+' | '-'; where: string; under?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[14px_minmax(44px,max-content)_minmax(0,1fr)] gap-x-1.5 text-body leading-body">
      <span aria-hidden className={cn('font-mono', PRIMARY)}>{sign}</span>
      <span className={cn('text-label leading-body whitespace-nowrap', TERTIARY)}>{where}</span>
      <div className="min-w-0">
        <p className="break-keep [overflow-wrap:anywhere]">{children}</p>
        {under ? <div className={cn('mt-0.5 break-keep [overflow-wrap:anywhere]', TERTIARY)}>{under}</div> : null}
      </div>
    </div>
  );
}

/** Under a line of the plan, a step smaller, so a two-line answer and both notes fit the band unscrolled. */
const Note = ({ children }: { children: ReactNode }) => <span className="block text-label leading-label">{children}</span>;

/**
 * What the agent is asked to do to the document: the answer goes into its text, and the question's
 * line goes. `conditions` says when a line comes out otherwise; once a turn was sent they are known.
 * The dated mark and the done item stand as they are written, in English, because Atlas finds the
 * answer again by the mark's exact words (`answer_stamp.rs`); a reader of another language is told what they mean.
 */
export function PlannedChange({ row, answer, conditions = true }: { row: ForYouQuestionRow; answer: string; conditions?: boolean }) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  const isEnglish = useLocale() === 'en';
  const today = todayStamp();
  const diff = answerDiff({ slug: row.slug, statement: row.statement, answer, subject: 'question', today, lastOpen: row.lastOpen ?? false });
  return (
    <div data-testid="for-you-planned" className="grid gap-1.5">
      <ChangeLine sign="+" where={t('answer.body')} under={conditions || !isEnglish ? <Note>{conditions ? t('answer.language') : null}{isEnglish ? null : ` ${tAnswer('stampMeans', { subject: 'question', date: today })}`}</Note> : null}>
        <ins className={cn('whitespace-pre-wrap no-underline', diff.answer ? PRIMARY : 'text-[color:var(--color-text-quaternary)]')}>{diff.answer || tAnswer('answerEmpty')}</ins>{' '}
        <span className={STAMP}>{diff.stamp}</span>
      </ChangeLine>
      {diff.done ? (
        <ChangeLine sign="+" where={row.line === null ? '' : t('questionLine', { line: row.line })} under={isEnglish ? null : <Note>{tAnswer('doneMeans', { subject: 'question', date: today })}</Note>}>
          <ins className={cn('no-underline', TERTIARY)}>{diff.done}</ins>
        </ChangeLine>
      ) : null}
      <ChangeLine sign="-" where={row.line === null ? '' : t('questionLine', { line: row.line })} under={conditions ? <Note>{tAnswer('diffContradiction', { subject: 'question' })}</Note> : null}>
        <del className={cn('decoration-[color:var(--color-text-quaternary)]', TERTIARY)}>{diff.removed}</del>
      </ChangeLine>
    </div>
  );
}
