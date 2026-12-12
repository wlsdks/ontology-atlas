import { useId, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveDismissMode,
  HarnessImproveEvidence,
  HarnessImproveKeptRow,
  HarnessImproveProposal,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button, CompactCopyButton, RowDisclosure } from '@/shared/ui';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';
import { CountPips } from '@/shared/ui/measure';

import {
  formatBytes,
  formatFigure,
  IMPROVE_RULE_KEY,
  keepPreview,
  keepPreviewText,
  MEMORY_INDEX_FILE,
  type ImproveRuleText,
} from '../../lib/improve-format';
import { ImproveDiff } from './ImproveDiff';
import { ImproveInfo } from './ImprovePopover';
import { costText, dateAndTime, kindTitle, problemText, shortDate, writeErrorText, type ImproveT } from './improve-text';

/** What became of a proposal pressed on this page: it stays in place, so the answer reads where the press was. */
export type ProposalOutcome =
  | { state: 'kept'; row: HarnessImproveKeptRow; undoError: HarnessImproveWriteError | null; undoFailed: boolean }
  | { state: 'undone'; file: string; noteEdited: boolean }
  | { state: 'refused'; error: HarnessImproveWriteError | null };

const CARD = 'rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]';
const SECTION_TITLE = 'text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';
/** The body sits under the title, past the rank, from the width where the rank has room beside it. */
const BODY_INSET = 'px-4 @min-[40rem]/harness:pl-14';

function ruleText(t: ImproveT, proposal: HarnessImproveProposal): ImproveRuleText {
  const key = IMPROVE_RULE_KEY[proposal.kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

/** The proposal's place in the ranking, 1 first. */
function Rank({ rank }: { rank: number }) {
  return (
    <span
      aria-hidden
      className="grid size-6 flex-none place-items-center rounded-chip bg-[color:var(--color-overlay-2)] text-label font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-secondary)]"
    >
      {rank}
    </span>
  );
}

/** One session the pattern showed in, as a card: its short id, then when and how much. */
function EvidenceCard({ row, proposal, t }: { row: HarnessImproveEvidence; proposal: HarnessImproveProposal; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const args = { session: row.session8, time: dateAndTime(format, row.atMs), figure: formatFigure(proposal.kind, row.figure, locale) };
  return (
    <li className="flex min-w-0 flex-col gap-0.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-3 py-2">
      <span className="sr-only">{row.agent ? t('evidence.rowSubagent', { ...args, agent: row.agent }) : t('evidence.row', args)}</span>
      <span aria-hidden className="truncate font-mono text-body text-[color:var(--color-text-primary)]">
        {row.agent ? `${row.agent} · ${row.session8}` : row.session8}
      </span>
      <span aria-hidden className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
        {args.time} · {args.figure}
      </span>
    </li>
  );
}

/** `learning.line` with pips for the sessions counted so far, and its (i). */
function LearningLine({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const format = useFormatter();
  const learning = proposal.learning;
  if (!learning) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="harness-improve-learning">
      <CountPips count={learning.count} limit={learning.total} />
      <p className="text-body tabular-nums text-[color:var(--color-text-secondary)]">
        {t('learning.line', { count: learning.count, total: learning.total })}
      </p>
      <ImproveInfo title={t('info.startingPoint.title')} testId="harness-improve-info-learning">
        <p>
          {t('learning.hint', {
            n: Math.max(0, learning.total - learning.count),
            date: shortDate(format, learning.afterAtMs),
          })}
        </p>
      </ImproveInfo>
    </div>
  );
}

function ProposalBody({ proposal, actions, t }: { proposal: HarnessImproveProposal; actions: ReactNode; t: ImproveT }) {
  const locale = useLocale();
  const preview = keepPreview(proposal.file, ruleText(t, proposal));
  return (
    <div className={cn('flex flex-col gap-5 border-t border-[color:var(--color-divider)] pb-4 pt-4', BODY_INSET)}>
      <div className="flex flex-col gap-1.5">
        <p className={cn(PROSE, 'text-[color:var(--color-text-primary)]')} data-testid="harness-improve-problem">
          {problemText(t, proposal, locale)}
        </p>
        {proposal.kind === 'longSession' ? <p className={PROSE}>{t('kinds.longSession.limit')}</p> : null}
      </div>

      <LearningLine proposal={proposal} t={t} />

      {proposal.evidence.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h4 className={SECTION_TITLE}>{t('evidence.title')}</h4>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2" data-testid="harness-improve-evidence">
            {proposal.evidence.map((row) => (
              <EvidenceCard key={`${row.session8}-${row.atMs}-${row.agent ?? ''}`} row={row} proposal={proposal} t={t} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h4 className={SECTION_TITLE}>{t('change.title')}</h4>
          <span className="text-label tabular-nums text-[color:var(--color-text-secondary)]">
            · {t('budget.adds', { bytes: formatBytes(proposal.bytesAdded, locale) })}
          </span>
        </div>
        <p className="text-body text-[color:var(--color-text-secondary)]">{t('change.newNote', { file: proposal.file })}</p>
        <ImproveDiff
          files={[
            { name: proposal.file, lines: preview.note, testId: 'harness-improve-preview-note' },
            { name: MEMORY_INDEX_FILE, lines: [preview.indexLine], testId: 'harness-improve-preview-index' },
          ]}
        />
        <p className="text-label text-[color:var(--color-text-tertiary)]">{t('proposal.scopePersonal')}</p>
      </section>

      {actions}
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
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2" data-testid="harness-improve-dismiss-choice">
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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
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
      <p className="min-w-[16rem] flex-1 text-label text-[color:var(--color-text-tertiary)] @min-[48rem]/harness:text-right">{t('effect.habit')}</p>
    </div>
  );
}

/** A kept proposal: the line saying what was written, and Undo; then what Undo did. */
function SettledProposal({
  proposal,
  rank,
  outcome,
  busy,
  onUndo,
  t,
}: {
  proposal: HarnessImproveProposal;
  rank: number;
  outcome: Extract<ProposalOutcome, { state: 'kept' | 'undone' }>;
  busy: boolean;
  onUndo: (row: HarnessImproveKeptRow) => void;
  t: ImproveT;
}) {
  const format = useFormatter();
  return (
    <li data-testid="harness-improve-proposal" data-kind={proposal.kind} data-outcome={outcome.state} className={cn(CARD, 'flex flex-col gap-2 px-4 py-3.5')}>
      <div className="flex items-center gap-3">
        <Rank rank={rank} />
        <h3 className="min-w-0 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{kindTitle(t, proposal.kind)}</h3>
      </div>
      <div className="@min-[40rem]/harness:pl-9">
        {outcome.state === 'kept' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p role="status" data-testid="harness-improve-kept-line" className="min-w-0 text-body text-[color:var(--color-text-secondary)]">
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
      </div>
    </li>
  );
}

/**
 * One numbered proposal card. Its head says what it is and what it costs; open, it shows the
 * problem, the sessions it showed in, the change as a diff, then Keep and Dismiss.
 */
export function ImproveProposal({
  proposal,
  rank,
  outcome,
  managed,
  repoName,
  open,
  busy,
  onToggle,
  onKeep,
  onUndo,
  onDismiss,
}: {
  proposal: HarnessImproveProposal;
  rank: number;
  outcome: ProposalOutcome | null;
  managed: boolean;
  repoName: string;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onKeep: () => void;
  onUndo: (row: HarnessImproveKeptRow) => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const bodyId = useId();
  if (outcome && outcome.state !== 'refused') {
    return <SettledProposal proposal={proposal} rank={rank} outcome={outcome} busy={busy} onUndo={onUndo} t={t} />;
  }
  return (
    <li data-testid="harness-improve-proposal" data-kind={proposal.kind} data-open={open} className={CARD}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          data-testid="harness-improve-proposal-toggle"
          onClick={onToggle}
          className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-card px-4 py-3.5 text-left outline-offset-[-2px] transition-colors hover:bg-[color:var(--color-overlay-1)]"
        >
          <Rank rank={rank} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="break-words text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
              {kindTitle(t, proposal.kind)}
            </span>
            <span className="text-label tabular-nums text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-cost">
              {costText(t, proposal, locale)}
            </span>
          </span>
          <DisclosureMark open={open} />
        </button>
      </h3>
      <RowDisclosure open={open} id={bodyId}>
        <ProposalBody
          proposal={proposal}
          t={t}
          actions={
            <ProposalActions
              proposal={proposal}
              managed={managed}
              repoName={repoName}
              busy={busy}
              onKeep={onKeep}
              onDismiss={onDismiss}
              t={t}
            />
          }
        />
      </RowDisclosure>
      {outcome?.state === 'refused' ? (
        <p role="alert" data-testid="harness-improve-error" className={cn('pb-3.5 text-body text-[color:var(--color-status-warning)]', BODY_INSET)}>
          {writeErrorText(t, outcome.error, proposal.file)}
        </p>
      ) : null}
    </li>
  );
}
