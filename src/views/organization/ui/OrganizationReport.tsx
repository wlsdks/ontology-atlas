import { FileText } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import type { OrganizationReport as Report } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, FeatureStage, useToast, WaitStage } from '@/shared/ui';
import { PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { organizationReportMarkdown } from '../lib/organization-report-markdown';
import { reportStage } from '../model/report-stage';
import { todayStamp } from '../model/use-organization-overview';
import { ReportLeftOut } from './ReportLeftOut';
import { ReportSections, type ReportLineTarget } from './ReportSections';
import { useReportWords } from './use-report-words';

/** The report's mark, large, on its stages. */
function ReportArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <FileText size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/**
 * The report for the customer's sponsor, as it reads when pasted: the title and what it rests on,
 * then the sections, with Copy the report beside the title and what the report leaves out in the
 * panel. A script computes it from the folder's claims; while a turn runs it stays as last read.
 */
export function OrganizationReport({
  report,
  failed,
  readNow,
  relationLabel,
  answerLabel,
  onOpenLine,
  rootPath = null,
  returnTo = null,
  onReached,
}: {
  report: Report | null;
  failed: boolean;
  readNow: () => void;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
  onOpenLine: (target: ReportLineTarget) => void;
  /** The folder a quoted file opens from. */
  rootPath?: string | null;
  /** The key of the line Back returns to, until it is drawn. */
  returnTo?: string | null;
  onReached?: (line: HTMLElement) => void;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const words = useReportWords(relationLabel, answerLabel);
  const stage = reportStage(report, failed);
  const today = todayStamp();

  if (stage === 'failed') {
    return (
      <FeatureStage
        data-testid="organization-report-failed"
        art={() => <ReportArtwork />}
        title={t('readFailed')}
        action={(
          <Button size="sm" data-testid="organization-report-read-again" onClick={readNow} className="atlas-touch-floor">
            {t('readAgain')}
          </Button>
        )}
      />
    );
  }
  if (stage === 'reading' || !report) {
    return <WaitStage mark="reading" delayed data-testid="organization-report-loading" className={PAGE_WAIT_LIFT} title={t('view.report')} />;
  }
  if (stage === 'nothing') {
    return (
      <FeatureStage
        data-testid="organization-report-nothing"
        data-report-stage={stage}
        art={() => <ReportArtwork />}
        title={t('report.nothingTitle')}
        body={t('report.nothingBody')}
      />
    );
  }

  const copyReport = async () => {
    if (await copyText(organizationReportMarkdown(report, today, words))) toast.show(t('copied'), 'info');
  };
  const basis = words.basis(report.basis);

  return (
    <div data-testid="organization-report" data-report-stage={stage} className="@container/report-view min-w-0">
      <div className="grid min-w-0 gap-10 @[60rem]/report-view:grid-cols-[minmax(0,1fr)_22rem] @[96rem]/report-view:grid-cols-[minmax(0,1fr)_24rem]">
        {/* One reading column at the document measure, as the report reads once pasted. */}
        <article aria-labelledby="organization-report-title" className="@container/report flex w-full min-w-0 max-w-[var(--measure-doc-column)] flex-col gap-10 justify-self-center pb-6">
          <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3 px-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 id="organization-report-title" data-testid="organization-report-title" className="break-words text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
                {words.title(today)}
              </h2>
              {basis ? <p data-testid="organization-report-basis" className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{basis}</p> : null}
            </div>
            <Button variant="outline" size="sm" data-testid="organization-copy-report" onClick={() => void copyReport()} className={cn('atlas-touch-floor flex-none')}>
              {t('report.copy')}
            </Button>
          </header>
          <ReportSections report={report} words={words} onOpenLine={onOpenLine} rootPath={rootPath} returnTo={returnTo} onReached={onReached} />
        </article>
        <aside
          data-testid="organization-report-aside"
          className={cn(
            'atlas-scroll-quiet min-w-0 border-t border-[color:var(--color-divider)] pt-6',
            '@[60rem]/report-view:sticky @[60rem]/report-view:top-19 @[60rem]/report-view:max-h-[calc(100dvh-6rem)] @[60rem]/report-view:self-start @[60rem]/report-view:overflow-y-auto @[60rem]/report-view:border-t-0 @[60rem]/report-view:border-l @[60rem]/report-view:pt-0 @[60rem]/report-view:pl-6',
          )}
        >
          <ReportLeftOut leftOut={report.leftOut} />
        </aside>
      </div>
    </div>
  );
}
