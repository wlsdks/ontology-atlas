import { useId, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveDismissMode,
  HarnessImproveKeptRow,
  HarnessImproveProposal,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button, CompactCopyButton, controlClass, RowDisclosure } from '@/shared/ui';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';

import {
  formatBytes,
  formatFigure,
  IMPROVE_RULE_KEY,
  keepPreview,
  keepPreviewText,
  MEMORY_INDEX_FILE,
  type ImproveRuleText,
} from '../../lib/improve-format';
import { ImproveInfo } from './ImprovePopover';
import { costText, dateAndTime, kindTitle, problemText, shortDate, writeErrorText, type ImproveT } from './improve-text';

/** What became of a proposal pressed on this page: it stays in place, so the answer reads where the press was. */
export type ProposalOutcome =
  | { state: 'kept'; row: HarnessImproveKeptRow; undoError: HarnessImproveWriteError | null; undoFailed: boolean }
  | { state: 'undone'; file: string; noteEdited: boolean }
  | { state: 'refused'; error: HarnessImproveWriteError | null };

const SECTION_TITLE = 'text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';

function ruleText(t: ImproveT, proposal: HarnessImproveProposal): ImproveRuleText {
  const key = IMPROVE_RULE_KEY[proposal.kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

function AddedFile({ name, lines, testId }: { name: string; lines: string[]; testId: string }) {
  return (
    <figure className="flex min-w-0 flex-col gap-1">
      <figcaption className="truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={name}>
        {name}
      </figcaption>
      <pre
        tabIndex={0}
        aria-label={name}
        data-testid={testId}
        className="overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-chip bg-[color:var(--color-overlay-1)] py-2 font-mono text-label text-[color:var(--color-text-primary)]"
      >
        {lines.map((line, index) => (
          <span key={index} className="flex gap-2 bg-[color:var(--color-success-a12)] px-3">
            <span aria-hidden className="select-none text-[color:var(--color-text-tertiary)]">+</span>
            <span className="min-w-0">{line === '' ? ' ' : line}</span>
          </span>
        ))}
      </pre>
    </figure>
  );
}

function ProposalBody({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const preview = keepPreview(proposal.file, ruleText(t, proposal));
  return (
    <div className="flex flex-col gap-4 pb-1 pl-7 pt-2">
      <div className="flex flex-col gap-1.5">
        <p className={cn(PROSE, 'text-[color:var(--color-text-primary)]')} data-testid="harness-improve-problem">
          {problemText(t, proposal, locale)}
        </p>
        {proposal.kind === 'longSession' ? <p className={PROSE}>{t('kinds.longSession.limit')}</p> : null}
      </div>

      {proposal.learning ? (
        <div className="flex items-center gap-1.5" data-testid="harness-improve-learning">
          <p className="text-body tabular-nums text-[color:var(--color-text-secondary)]">
            {t('learning.line', { count: proposal.learning.count, total: proposal.learning.total })}
          </p>
          <ImproveInfo title={t('info.startingPoint.title')} testId="harness-improve-info-learning">
            <p>
              {t('learning.hint', {
                n: Math.max(0, proposal.learning.total - proposal.learning.count),
                date: shortDate(format, proposal.learning.afterAtMs),
              })}
            </p>
          </ImproveInfo>
        </div>
      ) : null}

      {proposal.evidence.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h4 className={SECTION_TITLE}>{t('evidence.title')}</h4>
          <ul className="flex flex-col gap-0.5 font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">
            {proposal.evidence.map((row) => {
              const args = {
                session: row.session8,
                time: dateAndTime(format, row.atMs),
                figure: formatFigure(proposal.kind, row.figure, locale),
              };
              return (
                <li key={`${row.session8}-${row.atMs}-${row.agent ?? ''}`}>
                  {row.agent ? t('evidence.rowSubagent', { ...args, agent: row.agent }) : t('evidence.row', args)}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h4 className={SECTION_TITLE}>{t('change.title')}</h4>
        <p className="text-body text-[color:var(--color-text-secondary)]">
          {t('change.newNote', { file: proposal.file })}
          <span className="ml-2 tabular-nums text-[color:var(--color-text-tertiary)]">
            {t('budget.adds', { bytes: formatBytes(proposal.bytesAdded, locale) })}
          </span>
        </p>
        <div className="grid gap-3 @min-[56rem]/harness:grid-cols-2">
          <AddedFile name={proposal.file} lines={preview.note} testId="harness-improve-preview-note" />
          <AddedFile name={MEMORY_INDEX_FILE} lines={[preview.indexLine]} testId="harness-improve-preview-index" />
        </div>
        <p className="text-label text-[color:var(--color-text-tertiary)]">{t('proposal.scopePersonal')}</p>
      </section>

      <p className={PROSE}>{t('effect.habit')}</p>
    </div>
  );
}

/** Keep, or Copy under managed settings, and Dismiss, which asks once between Not now and Never. */
function ProposalActions({
  proposal,
  managed,
  repoName,
  busy,
  onKeep,
  onDismiss,
  t,
}: {
  proposal: HarnessImproveProposal;
  managed: boolean;
  repoName: string;
  busy: boolean;
  onKeep: () => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
  t: ImproveT;
}) {
  const [asking, setAsking] = useState(false);
  const copy = useCopyFeedback();
  const notNowHint = useId();
  const neverHint = useId();
  if (asking) {
    return (
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 pl-7" data-testid="harness-improve-dismiss-choice">
        <div className="flex flex-col items-start gap-1">
          <Button variant="outline" size="sm" disabled={busy} aria-describedby={notNowHint} data-testid="harness-improve-not-now" onClick={() => onDismiss('notNow')}>
            {t('action.notNow')}
          </Button>
          <span id={notNowHint} className="text-label text-[color:var(--color-text-tertiary)]">{t('action.notNowHint')}</span>
        </div>
        <div className="flex flex-col items-start gap-1">
          <Button variant="outline" size="sm" disabled={busy} aria-describedby={neverHint} data-testid="harness-improve-never" onClick={() => onDismiss('never')}>
            {t('action.never')}
          </Button>
          <span id={neverHint} className="text-label text-[color:var(--color-text-tertiary)]">{t('action.neverHint', { target: repoName })}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pl-7">
      {managed ? (
        <CompactCopyButton
          data-testid="harness-improve-copy"
          copied={false}
          state={copy.state}
          label={t('action.copy')}
          ariaLabel={t('action.copy')}
          onClick={() => void copy.copy(keepPreviewText(proposal.file, ruleText(t, proposal)))}
        />
      ) : (
        <Button variant="primary" size="sm" disabled={busy} data-testid="harness-improve-keep" onClick={onKeep}>
          {t('action.keep')}
        </Button>
      )}
      <Button variant="ghost" size="sm" disabled={busy} data-testid="harness-improve-dismiss" onClick={() => setAsking(true)}>
        {t('action.dismiss')}
      </Button>
    </div>
  );
}

/** A kept proposal: the line saying what was written, and Undo; then what Undo did. */
function SettledProposal({
  proposal,
  outcome,
  busy,
  onUndo,
  t,
}: {
  proposal: HarnessImproveProposal;
  outcome: Extract<ProposalOutcome, { state: 'kept' | 'undone' }>;
  busy: boolean;
  onUndo: (row: HarnessImproveKeptRow) => void;
  t: ImproveT;
}) {
  const format = useFormatter();
  return (
    <li
      data-testid="harness-improve-proposal"
      data-kind={proposal.kind}
      data-outcome={outcome.state}
      className="flex flex-col gap-2 border-b border-[color:var(--color-divider)] py-3 pl-7"
    >
      <h3 className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{kindTitle(t, proposal.kind)}</h3>
      {outcome.state === 'kept' ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="status" data-testid="harness-improve-kept-line" className="text-body text-[color:var(--color-text-secondary)]">
            {t('kept.line', { time: dateAndTime(format, outcome.row.atMs), file: outcome.row.file })}
          </p>
          <Button variant="outline" size="sm" disabled={busy} data-testid="harness-improve-undo" onClick={() => onUndo(outcome.row)}>
            {t('action.undo')}
          </Button>
          {outcome.undoFailed ? (
            <p role="alert" data-testid="harness-improve-error" className="w-full text-body text-[color:var(--color-status-warning)]">
              {writeErrorText(t, outcome.undoError, outcome.row.file)}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <p role="status" data-testid="harness-improve-undone-line" className="text-body text-[color:var(--color-text-secondary)]">
            {t('kept.undone', { file: outcome.file })}
          </p>
          {outcome.noteEdited ? (
            <p data-testid="harness-improve-error" className="text-body text-[color:var(--color-status-warning)]">
              {writeErrorText(t, 'noteEdited', outcome.file)}
            </p>
          ) : null}
        </div>
      )}
    </li>
  );
}

export function ImproveProposal({
  proposal,
  outcome,
  managed,
  repoName,
  defaultOpen,
  busy,
  onKeep,
  onUndo,
  onDismiss,
}: {
  proposal: HarnessImproveProposal;
  outcome: ProposalOutcome | null;
  managed: boolean;
  repoName: string;
  defaultOpen: boolean;
  busy: boolean;
  onKeep: () => void;
  onUndo: (row: HarnessImproveKeptRow) => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  if (outcome && outcome.state !== 'refused') {
    return <SettledProposal proposal={proposal} outcome={outcome} busy={busy} onUndo={onUndo} t={t} />;
  }
  return (
    <li data-testid="harness-improve-proposal" data-kind={proposal.kind} className="flex flex-col gap-2 border-b border-[color:var(--color-divider)] py-3">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          data-testid="harness-improve-proposal-toggle"
          onClick={() => setOpen((value) => !value)}
          className={controlClass({
            shape: 'link',
            size: 'lg',
            tone: 'strong',
            className: 'max-w-full gap-1.5 text-left font-[var(--font-weight-emphasis)]',
          })}
        >
          <DisclosureMark open={open} />
          <span className="min-w-0 break-words">{kindTitle(t, proposal.kind)}</span>
        </button>
      </h3>
      <p className="pl-7 text-label tabular-nums text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-cost">
        {costText(t, proposal, locale)}
      </p>
      <RowDisclosure open={open} id={bodyId}>
        <ProposalBody proposal={proposal} t={t} />
      </RowDisclosure>
      <ProposalActions
        proposal={proposal}
        managed={managed}
        repoName={repoName}
        busy={busy}
        onKeep={onKeep}
        onDismiss={onDismiss}
        t={t}
      />
      {outcome?.state === 'refused' ? (
        <p role="alert" data-testid="harness-improve-error" className="pl-7 text-body text-[color:var(--color-status-warning)]">
          {writeErrorText(t, outcome.error, proposal.file)}
        </p>
      ) : null}
    </li>
  );
}
