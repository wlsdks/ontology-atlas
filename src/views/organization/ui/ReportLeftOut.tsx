import type { ReactNode } from 'react';
import { FileText, NotebookPen } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ReportLeftOut as LeftOutCounts } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { VerdictMark } from '@/widgets/organization-measure';

import { BasisMark } from '@/widgets/organization-claim';
import { StanceGlyph } from './chart/StanceMark';

/** One kind left out: its mark, then how many. A kind with none left out is not shown. */
function LeftOutRow({ kind, count, mark, children }: { kind: string; count: number; mark: ReactNode; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <li
      data-testid="organization-report-left-out-row"
      data-kind={kind}
      data-count={count}
      className="flex min-w-0 items-center gap-3 text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      <span aria-hidden className="flex w-9 flex-none items-center justify-center">{mark}</span>
      <span className="min-w-0 tabular-nums">{children}</span>
    </li>
  );
}

/**
 * The report's panel: what it leaves out, so the person knows the page is not the whole folder.
 * Spoken and seen claims are in the report only as counts; secondhand stances, open questions and
 * the person's own readings are not in it at all. Only kinds with something left out are listed.
 */
export function ReportLeftOut({ leftOut }: { leftOut: LeftOutCounts }) {
  const t = useTranslations('organization');
  return (
    <div data-testid="organization-report-left-out" className="flex min-w-0 flex-col gap-5 pb-6">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <FileText size={12} strokeWidth={1.75} aria-hidden />
          {t('view.report')}
        </p>
        <h2 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('report.leftOutTitle')}</h2>
        <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('report.leftOutLine')}</p>
      </div>
      {leftOut.spoken + leftOut.secondhand + leftOut.openQuestions + leftOut.readings + leftOut.measuresWithoutValue === 0 ? null : <ul className="flex flex-col gap-2.5">
        <LeftOutRow kind="words" count={leftOut.spoken} mark={<span className="inline-flex items-center gap-1"><BasisMark basis="said" /><BasisMark basis="seen" /></span>}>
          {t('report.leftOut.words', { count: leftOut.spoken })}
        </LeftOutRow>
        <LeftOutRow kind="secondhand" count={leftOut.secondhand} mark={<StanceGlyph mark={{ stance: 'wants', secondhand: true }} />}>
          {t('report.leftOut.secondhand', { count: leftOut.secondhand })}
        </LeftOutRow>
        <LeftOutRow
          kind="questions"
          count={leftOut.openQuestions}
          mark={<span className="inline-flex size-3.5 items-center justify-center rounded-full border border-dotted border-[color:var(--color-text-tertiary)] text-caption leading-caption text-[color:var(--color-text-tertiary)]">?</span>}
        >
          {t('report.leftOut.questions', { count: leftOut.openQuestions })}
        </LeftOutRow>
        <LeftOutRow kind="measures" count={leftOut.measuresWithoutValue} mark={<VerdictMark kind="no-readings" word={false} />}>
          {t('report.leftOut.measures', { count: leftOut.measuresWithoutValue })}
        </LeftOutRow>
        <LeftOutRow kind="readings" count={leftOut.readings} mark={<NotebookPen size={14} strokeWidth={1.75} className="text-[color:var(--color-text-tertiary)]" />}>
          {t('report.leftOut.readings', { count: leftOut.readings })}
        </LeftOutRow>
      </ul>}
    </div>
  );
}
