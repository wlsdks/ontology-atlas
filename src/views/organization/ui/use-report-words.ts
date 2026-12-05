import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { useMeasureFormat, type MeasuresTranslate } from '@/widgets/organization-measure';

import type { ReportWords } from '../lib/organization-report-markdown';
import { reportMeasureWords, type ReportTranslate } from '../lib/report-measure-words';
import { REPORT_SECTIONS, type ReportSectionName } from '../model/report-sections';

/** The words of the report in the screen's locale, shared by the page and the copied Markdown. */
export function useReportWords(
  relationLabel: (says: string) => string,
  answerLabel: (says: string, answer: string) => string,
): ReportWords {
  const t = useTranslations('organization');
  const tMeasures = useTranslations('organization.measures') as unknown as MeasuresTranslate;
  const format = useMeasureFormat();
  return useMemo(() => ({
    title: (date) => t('report.title', { date }),
    basis: (basis) => (basis.from && basis.to ? t('report.basis', { sources: basis.sources, claims: basis.claims, from: basis.from, to: basis.to }) : null),
    sections: Object.fromEntries(REPORT_SECTIONS.map((section) => [section, t(`report.sections.${section}`)])) as Record<ReportSectionName, string>,
    paper: t('report.paper'),
    practice: t('report.practice'),
    answerWithheld: t('report.answerWithheld'),
    relationLabel,
    answerLabel,
    // `ruledOut` is named with the ruling's date, which a report side does not carry.
    retired: (retired) => (retired === 'ruledOut' ? null : t(retired)),
    said: (heard) => t('report.said', { count: heard.count, date: heard.latest }),
    seen: (heard) => t('report.seen', { count: heard.count, date: heard.latest }),
    writtenMore: (count) => t('report.writtenMore', { count }),
    wantedBy: (names) => t('report.wantedBy', { names }),
    wantedSpokenOnly: (count, alone) => (alone ? t('report.wantedSpokenOnlyAlone', { count }) : t('report.wantedSpokenOnly', { count })),
    due: (date) => t('due', { date }),
    daysLate: (count) => t('daysLate', { count }),
    measure: (line) => reportMeasureWords(line, t as unknown as ReportTranslate, tMeasures, format),
  }), [answerLabel, format, relationLabel, t, tMeasures]);
}
