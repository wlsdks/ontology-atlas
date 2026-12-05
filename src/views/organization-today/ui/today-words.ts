import { useMemo } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { relationLabel, type RelationWords } from '@/shared/lib/organization/relation-label';
import type { OrganizationRisk, RiskKind } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { riskWhy, type Party } from '../model/today-layout';

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar day `YYYY-MM-DD` as a local date at midnight, for the formatter. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00`);

/** The words Today puts on its rows, each from the crate's own values. */
export function useTodayWords() {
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
    const kind = (value: RiskKind) => t(`today.risks.kinds.${value}`);
    const party = (value: Party) => (value.me ? t('today.promises.me') : value.title);
    const parties = (from: readonly Party[], to: readonly Party[]) => t('today.promises.parties', {
      from: from.map(party).join(', '),
      to: to.map(party).join(', '),
    });
    /** The one clause of why a risk's row says; empty when its answer gives none. */
    const why = (risk: OrganizationRisk): string => {
      const clause = riskWhy(risk);
      if (!clause) return '';
      switch (clause.kind) {
        case 'late': return t('today.risks.late', { days: clause.days });
        case 'soon': return t('today.risks.soon', { days: clause.days });
        case 'differ': return t('today.risks.differ', { first: clause.answers[0] ?? '', second: clause.answers.slice(1).join(', ') });
        case 'unknown': return t('today.risks.unknown', { says: says(clause.says) });
        case 'rests': return t('today.risks.rests', { count: clause.count });
        case 'answer': return t('today.risks.answer', { says: says(clause.says), answer: answer(clause.says, clause.answer) });
      }
    };
    return { t, format, says, answer, day, kind, party, parties, why };
  }, [format, t]);
}

export type TodayWords = ReturnType<typeof useTodayWords>;
