import { useMemo } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { relationLabel, type RelationWords } from '@/shared/lib/organization/relation-label';
import type { OrganizationRisk, RiskReason } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { partiesWording, riskLabel, riskNext, riskSentence, type Party } from '../model/today-layout';

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar day `YYYY-MM-DD` as a local date at midnight, for the formatter. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00`);

/**
 * The words Today puts on its rows, each from the crate's own values. `holderUnread` holds the
 * documents whose holder's file could not be read: nobody having said is not what they show.
 */
export function useTodayWords(holderUnread: ReadonlySet<string>) {
  const t = useTranslations('organization');
  const format = useFormatter();
  return useMemo(() => {
    const relations = t.raw('relations') as RelationWords;
    const says = (word: string) => relationLabel(word, relations);
    const day = (value: string) => format.dateTime(dayDate(value), { month: 'short', day: 'numeric' });
    /** A literal answer as the screen says it: a promise's state in words, a calendar day as a day, anything else as written. */
    const answer = (word: string, value: string) => {
      if (word === 'state' && t.has(`states.${value}`)) return t(`states.${value}`);
      return CALENDAR_DAY.test(value) ? day(value) : value;
    };
    /** What a risk rests on, or why there is no answer. */
    const reasonAnswer = (reason: RiskReason) => {
      if (reason.answer !== null) return answer(reason.says, reason.answer);
      return t(holderUnread.has(reason.slug) ? 'unread.holder' : 'today.risks.nobodySaid');
    };
    /** Names joined as this locale joins them: "A, B and C", or with `or` for answers that differ. */
    const all = (names: readonly string[]) => format.list(names, { type: 'conjunction' });
    const either = (names: readonly string[]) => format.list(names, { type: 'disjunction' });
    const kind = (risk: OrganizationRisk) => t(`today.risks.kinds.${riskLabel(risk)}`);
    const party = (value: Party) => (value.me ? t('today.promises.me') : value.title);
    const parties = (from: readonly Party[], to: readonly Party[]) => t(`today.promises.${partiesWording(from.length, to.length)}`, {
      from: from.map(party).join(', '),
      to: to.map(party).join(', '),
    });
    /**
     * The one sentence of why a risk matters, one message per shape; empty when the risk lacks a part
     * it needs. Under the promise's own title (`titled`) a promise's sentence leaves its name out.
     */
    const why = (risk: OrganizationRisk, titled = false): string => {
      const sentence = riskSentence(risk);
      if (!sentence) return '';
      switch (sentence.kind) {
        case 'late': return titled ? t('today.why.lateHere', { days: sentence.days }) : t('today.why.late', { subject: sentence.subject, days: sentence.days });
        case 'soon': return titled ? t('today.why.soonHere', { days: sentence.days }) : t('today.why.soon', { subject: sentence.subject, days: sentence.days });
        case 'unknown': return t(risk.reasons.some((reason) => reason.answer === null && holderUnread.has(reason.slug)) ? 'today.why.unknownUnread' : 'today.why.unknown', { subject: sentence.subject, works: sentence.works, more: sentence.more, says: sentence.says });
        case 'differ': return t('today.why.differ', {
          subject: sentence.subject,
          works: sentence.works,
          more: sentence.more,
          relation: says(sentence.says),
          answers: either(sentence.answers),
        });
        case 'opposedBy': return t('today.why.opposedBy', { subject: sentence.subject, opposers: all(sentence.opposers), count: sentence.opposers.length });
        case 'pulls': return t('today.why.pulls', { subject: sentence.subject, other: sentence.other });
        case 'oneSeat': return t('today.why.oneSeat', { subject: sentence.subject, count: sentence.count });
        case 'thin': return t('today.why.thin', {
          subject: sentence.subject,
          count: sentence.count,
          relation: says(sentence.says),
          answer: answer(sentence.says, sentence.answer),
        });
      }
    };
    /** The next move as its own sentence: whom to ask, or that it is the person's own; empty when none is computed. */
    const next = (risk: OrganizationRisk): string => {
      const move = riskNext(risk);
      if (!move) return '';
      return move.kind === 'ask' ? t('today.why.ask', { seats: all(move.seats) }) : t('today.why.yours');
    };
    /** Why, then the next move, joined as this locale joins two sentences; `titled` as for `why`. */
    const whyAndNext = (risk: OrganizationRisk, titled = false): string => {
      const [first, second] = [why(risk, titled), next(risk)];
      return first && second ? t('today.why.withNext', { why: first, next: second }) : first || second;
    };
    return { t, format, says, answer, reasonAnswer, day, all, kind, party, parties, why, next, whyAndNext };
  }, [format, holderUnread, t]);
}

export type TodayWords = ReturnType<typeof useTodayWords>;
