import { useId, useState } from 'react';
import { useFormatter, useLocale } from 'use-intl';

import type {
  HarnessImproveDismissMode,
  HarnessImproveProposal,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { InspectorLayout } from '@/widgets/harness-setup';
import { cn } from '@/shared/lib/cn';
import { RowDisclosure } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { CountPips } from '@/shared/ui/measure';

import { keepPreview, MEMORY_INDEX_FILE } from '../../../lib/improve-format';
import { ImproveInfo } from '../ImprovePopover';
import { figureText, kindTitle, problemText, ruleText, shortDate, weekText, writeErrorText, type ImproveT } from '../improve-text';
import { EvidenceTable } from './EvidenceTable';
import { excessField, excessOf, type Excess } from './excess';
import { ExcessDots } from './ExcessDots';
import { ImproveDiff } from './ImproveDiff';
import { ProposalActions } from './ProposalActions';

/** `learning.line` with pips for the sessions counted so far, and its (i). */
function LearningLine({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const format = useFormatter();
  const learning = proposal.learning;
  if (!learning) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="harness-improve-learning">
      <CountPips count={learning.count} limit={learning.total} />
      <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]">{t('learning.line', { count: learning.count, total: learning.total })}</p>
      <ImproveInfo title={t('info.startingPoint.title')} testId="harness-improve-info-learning" align="right">
        <p>{t('learning.hint', { n: Math.max(0, learning.total - learning.count), date: shortDate(format, learning.afterAtMs) })}</p>
      </ImproveInfo>
    </div>
  );
}

/** What a note cannot do for overlap, with the shared-machine pattern behind its (i). */
function OverlapLimit({ t }: { t: ImproveT }) {
  return (
    <div className="mt-3 flex items-start gap-2" data-testid="harness-improve-overlap-limit">
      <p className="min-w-0 flex-1 text-label text-[color:var(--color-text-tertiary)]">{t('kinds.overlap.limit')}</p>
      <ImproveInfo title={t('info.sharedMachine.title')} testId="harness-improve-info-shared-machine" align="right">
        <p>{t('info.sharedMachine.body')}</p>
        <p>{t('info.sharedMachine.cannotSee')}</p>
      </ImproveInfo>
    </div>
  );
}

/** The figure drawn as dots, white to the limit, over a key that says what each ink and one dot stand for. */
function ExcessPicture({ excess, t }: { excess: Excess; t: ImproveT }) {
  const locale = useLocale();
  const { dots, dotsToLimit, amountPerDot } = excessField(excess);
  const { kind } = excess;
  return (
    <div className="mt-4.5">
      <ExcessDots count={dots} limit={dotsToLimit} />
      <div data-testid="harness-improve-dots-key" className="mt-3 flex flex-wrap items-center gap-x-4.5 gap-y-1 text-body tabular-nums text-[color:var(--color-text-secondary)]">
        <span className="inline-flex items-center gap-1.75">
          <span aria-hidden className="size-1.75 flex-none bg-[color:var(--color-text-primary)]" />
          {t(`detail.excess.upTo.${kind}`, { limit: figureText(kind, excess.limit, locale) })}
        </span>
        <span className="inline-flex items-center gap-1.75">
          <span aria-hidden className="size-1.75 flex-none bg-[color:var(--color-indigo-accent)]" />
          {t(`detail.excess.over.${kind}`)}
        </span>
        <span className="ml-auto text-[color:var(--color-text-tertiary)]">{t(`detail.excess.dot.${kind}`, { amount: amountPerDot })}</span>
      </div>
    </div>
  );
}

/** The note as the agent will read it; a press on its file name shows both files as they will be written. */
function NoteToWrite({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const [showsFiles, setShowsFiles] = useState(false);
  const bodyId = useId();
  const rule = ruleText(t, proposal);
  const preview = keepPreview(proposal.file, rule);
  return (
    <div className="mt-2.5 overflow-hidden rounded-card bg-[color:var(--color-canvas)]">
      <button
        type="button"
        aria-expanded={showsFiles}
        aria-controls={bodyId}
        data-testid="harness-improve-raw-toggle"
        onClick={() => setShowsFiles((shows) => !shows)}
        className={controlClass({
          shape: 'row',
          size: 'md',
          stacked: true,
          tone: 'secondary',
          hoverInk: 'strong',
          className: 'min-h-9.5 flex-wrap justify-between gap-x-3 gap-y-0.5 border-b border-[color:var(--color-border-soft)] px-4 py-2.25 hover:bg-[color:var(--color-overlay-2)]',
        })}
      >
        <span className="min-w-0 break-all font-mono text-code">{proposal.file}</span>
        <span className="text-label text-[color:var(--color-text-tertiary)]">{t('detail.files')}</span>
        <span className="sr-only">{t('detail.raw')}</span>
      </button>
      <div id={bodyId}>
        {showsFiles ? (
          <div className="motion-swap-in px-4 pt-3.5 pb-4">
            <ImproveDiff
              files={[
                { name: proposal.file, lines: preview.note, testId: 'harness-improve-preview-note' },
                { name: MEMORY_INDEX_FILE, lines: [preview.indexLine], testId: 'harness-improve-preview-index' },
              ]}
            />
          </div>
        ) : (
          <p data-testid="harness-improve-rule" className="px-4 pt-3.5 pb-4 text-body-lg leading-title text-[color:var(--color-text-primary)]">
            {rule.body}
          </p>
        )}
      </div>
    </div>
  );
}

function Lead({ proposal, excess, t }: { proposal: HarnessImproveProposal; excess: Excess | null; t: ImproveT }) {
  const locale = useLocale();
  return (
    <p data-testid="harness-improve-lead" className="mt-2 text-body-lg tabular-nums text-[color:var(--color-text-secondary)]">
      {excess
        ? t.rich(`detail.lead.${excess.kind}`, {
            figure: figureText(excess.kind, excess.figure, locale),
            limit: figureText(excess.kind, excess.limit, locale),
            tool: proposal.problem.tool ?? '',
            b: (figure) => <strong className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{figure}</strong>,
          })
        : problemText(t, proposal.kind, proposal.problem, locale)}
    </p>
  );
}

/**
 * The selected proposal: how far its largest figure ran past the limit, drawn dot by dot, what the
 * week came to, and the note the agent would read, over Keep and Skip. A proposal no single figure
 * decides shows where it happened in place of the dots.
 */
export function ImproveProposalDetail({
  managed,
  proposal,
  repoName,
  busy,
  refused,
  onKeep,
  onDismiss,
  t,
}: {
  managed: boolean;
  proposal: HarnessImproveProposal;
  repoName: string;
  busy: boolean;
  /** Why the last Keep of this proposal was refused, once it was, and the file or folder that is about. */
  refused: { error: HarnessImproveWriteError | null; file: string } | null;
  onKeep: () => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
  t: ImproveT;
}) {
  const locale = useLocale();
  const [showsWhere, setShowsWhere] = useState(false);
  const whereId = useId();
  const excess = excessOf(proposal.kind, proposal.problem);
  const hasEvidence = proposal.evidence.length > 0;
  return (
    <section data-testid="harness-improve-detail" data-kind={proposal.kind} aria-label={kindTitle(t, proposal.kind)} className="flex min-h-0 flex-1 flex-col">
      <InspectorLayout
        bodyClassName="pt-7 pb-6"
        foot={
          <div className="flex flex-col gap-2.5">
            {refused ? (
              <p role="alert" data-testid="harness-improve-error" className="text-body text-[color:var(--color-status-warning)]">
                {writeErrorText(t, refused.error, refused.file)}
              </p>
            ) : null}
            <ProposalActions proposal={proposal} managed={managed} repoName={repoName} busy={busy} onKeep={onKeep} onDismiss={onDismiss} t={t} />
            <LearningLine proposal={proposal} t={t} />
            {managed ? null : <p className="text-body text-[color:var(--color-text-secondary)]">{t('proposal.scopePersonal')}</p>}
          </div>
        }
      >
        <div className="motion-swap-in">
          <h3 className="text-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{kindTitle(t, proposal.kind)}</h3>
          <Lead proposal={proposal} excess={excess} t={t} />
          {excess ? <ExcessPicture excess={excess} t={t} /> : null}
          {!excess && hasEvidence ? (
            <div className="mt-4.5">
              <EvidenceTable proposal={proposal} t={t} />
            </div>
          ) : null}
          <p data-testid="harness-improve-week" className="mt-4.5 text-body tabular-nums text-[color:var(--color-text-secondary)]">
            {weekText(t, proposal, locale)}{' '}
            {excess && hasEvidence ? (
              <button
                type="button"
                aria-expanded={showsWhere}
                aria-controls={whereId}
                data-testid="harness-improve-evidence-toggle"
                onClick={() => setShowsWhere((shows) => !shows)}
                className={cn(
                  controlClass({ shape: 'link', size: 'lg', tone: 'strong' }),
                  'inline min-h-0 text-left underline decoration-[color:var(--color-border-strong)] underline-offset-4 hover:bg-[color:var(--color-overlay-2)]',
                )}
              >
                {t('detail.see')}
              </button>
            ) : null}
          </p>
          {excess && hasEvidence ? (
            <RowDisclosure open={showsWhere} id={whereId} className="pt-3">
              <EvidenceTable proposal={proposal} t={t} />
            </RowDisclosure>
          ) : null}
          {proposal.kind === 'overlap' ? <OverlapLimit t={t} /> : null}
          <h4 className="mt-7 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('detail.reads')}</h4>
          <NoteToWrite proposal={proposal} t={t} />
        </div>
      </InspectorLayout>
    </section>
  );
}
