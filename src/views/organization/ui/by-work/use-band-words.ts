import { useMemo } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { OverviewAnswer, OverviewClaim, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { holderOf, standingAnswers, useClaimAge } from '@/widgets/organization-claim';

import { comparedAnswers } from '../../model/answers-compared';
import { todayStamp } from '../../model/use-organization-overview';
import { missingLine } from '../../model/what-to-ask';
import { WHOSE, type QuestionRow } from '../../model/work-bands';

/** What the page already knows of the folder's words. */
export interface RecordWords {
  documents: ReadonlyMap<string, OverviewDocument>;
  /** Documents whose holder's file could not be read. */
  holderUnread: ReadonlySet<string>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The words the bands and the comparison share: names in a row, days, answers, who stands behind a document. */
export function useBandWords({ documents, holderUnread, titleOf, relationLabel, answerLabel }: RecordWords) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const locale = useLocale();
  const ageOf = useClaimAge();
  return useMemo(() => {
    const comma = locale === 'ja' || locale === 'zh' ? '、' : ', ';
    const list = (names: readonly string[]) => names.join(comma);
    const today = todayStamp();
    const day = (stamp: string) => {
      const date = new Date(`${stamp}T00:00:00`);
      if (Number.isNaN(date.getTime())) return t('compare.noDate');
      return format.dateTime(date, stamp.slice(0, 4) === today.slice(0, 4)
        ? { month: 'short', day: 'numeric' }
        : { year: 'numeric', month: locale === 'en' ? 'short' : 'numeric', day: 'numeric' });
    };
    const answer = (says: string, { answer: text, to }: Pick<OverviewAnswer, 'answer' | 'to'>) =>
      (to ? text || titleOf(to) : DAY.test(text) ? day(text) : answerLabel(says, text));
    /** The answers a relation stands on, in the order each was first given. */
    const answers = (slug: string, says: string) => comparedAnswers(standingAnswers(documents.get(slug), says), today);
    /** Text a finding names: a document's title, a day, or the words as written. */
    const named = (says: string, value: string) => (documents.has(value) ? titleOf(value) : answer(says, { answer: value, to: null }));
    /** A relation of `slug`, after the document's title where the band is another's. */
    const subject = (slug: string, says: string, own: string) => (slug === own ? relationLabel(says) : t('band.subject', { title: titleOf(slug), label: relationLabel(says) }));
    return {
      list, day, ageOf, answers, answer, named, subject, today,
      standing: (slug: string, says: string) => list(answers(slug, says).map((given) => answer(says, given.answer))),
      /** The newest claim behind what stands. */
      newest: (slug: string, says: string): OverviewClaim | null =>
        answers(slug, says).flatMap(({ claims }) => claims).reduce<OverviewClaim | null>((newest, claim) => (newest && newest.when >= claim.when ? newest : claim), null),
      who: (document: OverviewDocument) => list(standingAnswers(document, WHOSE[document.type]).map((given) => answer(WHOSE[document.type], given))),
      speaker: (role: string) => {
        const holder = holderOf(documents, role);
        return holder ? list([titleOf(role), holder]) : titleOf(role);
      },
      question: (row: QuestionRow) => (row.kind === 'question'
        ? row.text
        : row.lastAnswerEnded.length > 0
          ? t('paperNamesGone', { title: list(row.lastAnswerEnded.map((value) => named(row.says, value))) })
          : missingLine(documents.get(row.slug), row.says, holderUnread.has(row.slug), {
            relationLabel,
            nobodySaid: (says) => t('nobodySaidOf', { says, relation: relationLabel(says) }),
            holderUnread: t('unread.holder'),
            ruledOut: (date) => t('ruledOut', { date }),
          })),
      titleOf,
    };
  }, [ageOf, answerLabel, documents, format, holderUnread, locale, relationLabel, t, titleOf]);
}

export type BandWords = ReturnType<typeof useBandWords>;
