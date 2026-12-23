import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveDismissMode,
  HarnessImproveProposal,
  HarnessImproveState,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { InspectorLayout } from '@/widgets/harness-setup';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button, CompactCopyButton, Disclosure } from '@/shared/ui';
import { CountPips } from '@/shared/ui/measure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import {
  formatBytes,
  formatCount,
  formatFigure,
  formatMinutes,
  formatShare,
  formatTokens,
  IMPROVE_RULE_KEY,
  keepPreview,
  keepPreviewText,
  MEMORY_INDEX_FILE,
  type ImproveRuleText,
} from '../../lib/improve-format';
import { evidenceSessions, figureNow, proposalFacts, proposalUnit, sessionStartBytes, type ProposalFact } from './improve-board';
import { ImproveDiff } from './ImproveDiff';
import { ImproveInfo } from './ImprovePopover';
import { dateAndTime, evidenceText, kindTitle, shortDate, writeErrorText, type ImproveT } from './improve-text';

const KICKER = 'text-label text-[color:var(--color-text-tertiary)]';
const PANEL_TITLE = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const NOTE = 'text-label text-[color:var(--color-text-tertiary)]';
const DASH = '—';

function ruleText(t: ImproveT, proposal: HarnessImproveProposal): ImproveRuleText {
  const key = IMPROVE_RULE_KEY[proposal.kind];
  return { name: t(`rules.${key}.name`), description: t(`rules.${key}.description`), body: t(`rules.${key}.body`) };
}

function factValue(fact: ProposalFact, locale: string): string {
  switch (fact.format) {
    case 'tokens':
      return formatTokens(fact.value, locale);
    case 'minutes':
      return formatMinutes(fact.value, locale);
    case 'ofTotal':
      return fact.total === undefined ? formatCount(fact.value, locale) : `${formatCount(fact.value, locale)}/${formatCount(fact.total, locale)}`;
    case 'count':
      return formatCount(fact.value, locale);
  }
}

/** Up to three figures side by side, each a large number over what it counts. */
export function FactsStrip({ facts, testId }: { facts: { key: string; value: string; label: string; ink?: string }[]; testId: string }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-3 border-y border-[color:var(--color-divider)]">
      {facts.map((fact) => (
        <div key={fact.key} data-fact={fact.key} className="flex min-w-0 flex-col-reverse justify-end gap-1 border-r border-[color:var(--color-divider)] py-3 pr-2 pl-2 first:pl-0 last:border-r-0">
          <dt className="text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{fact.label}</dt>
          <dd className={cn('text-title font-[var(--font-weight-emphasis)] tabular-nums', fact.ink ?? 'text-[color:var(--color-text-primary)]')}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const EVIDENCE_HEAD = 'py-1.5 pr-3 text-left align-bottom text-label font-normal text-[color:var(--color-text-tertiary)] last:pr-0';
const EVIDENCE_CELL = 'py-1.5 pr-3 align-top text-label last:pr-0';

/** The sessions the pattern showed in, one row each, with the subagent and the at-once count when any row has one. */
function EvidenceTable({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const agents = proposal.evidence.some((row) => row.agent !== null);
  const atOnce = proposal.kind === 'overlap';
  return (
    <table className="w-full border-collapse" data-testid="harness-improve-evidence">
      <thead>
        <tr className="border-b border-[color:var(--color-divider)]">
          {agents ? <th scope="col" className={EVIDENCE_HEAD}>{t('evidence.colAgent')}</th> : null}
          <th scope="col" className={EVIDENCE_HEAD}>{t('evidence.colSession')}</th>
          <th scope="col" className={EVIDENCE_HEAD}>{t('evidence.colTime')}</th>
          <th scope="col" className={cn(EVIDENCE_HEAD, 'text-right')}>{t(`evidence.figure.${proposal.kind}`)}</th>
          {atOnce ? <th scope="col" className={cn(EVIDENCE_HEAD, 'text-right')}>{t('evidence.colPeak')}</th> : null}
        </tr>
      </thead>
      <tbody>
        {proposal.evidence.map((row) => (
          <tr key={`${row.session8}-${row.atMs}-${row.agent ?? ''}`} data-testid="harness-improve-evidence-row" className="border-b border-[color:var(--color-divider)] last:border-b-0">
            {agents ? <td className={cn(EVIDENCE_CELL, 'break-words text-[color:var(--color-text-primary)]')}>{row.agent ?? DASH}</td> : null}
            <td className={cn(EVIDENCE_CELL, 'whitespace-nowrap font-mono text-[color:var(--color-text-primary)]')}>{row.session8}</td>
            <td className={cn(EVIDENCE_CELL, 'tabular-nums text-[color:var(--color-text-secondary)]')}>{dateAndTime(format, row.atMs)}</td>
            <td className={cn(EVIDENCE_CELL, 'text-right tabular-nums text-[color:var(--color-text-primary)]')}>{evidenceText(t, proposal.kind, row.figure, locale)}</td>
            {atOnce ? (
              <td className={cn(EVIDENCE_CELL, 'text-right tabular-nums text-[color:var(--color-text-primary)]')}>
                {row.atOnce == null ? DASH : formatCount(row.atOnce, locale)}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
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
      <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]">{t('learning.line', { count: learning.count, total: learning.total })}</p>
      <ImproveInfo title={t('info.startingPoint.title')} testId="harness-improve-info-learning" align="right">
        <p>{t('learning.hint', { n: Math.max(0, learning.total - learning.count), date: shortDate(format, learning.afterAtMs) })}</p>
      </ImproveInfo>
    </div>
  );
}

/** What a note cannot do for a kind, and for overlap the shared-machine pattern behind its (i). */
function KindLimit({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  if (proposal.kind === 'longSession') return <p className={NOTE}>{t('kinds.longSession.limit')}</p>;
  if (proposal.kind !== 'overlap') return null;
  return (
    <div className="flex items-start gap-2" data-testid="harness-improve-overlap-limit">
      <p className={cn(NOTE, 'min-w-0 flex-1')}>{t('kinds.overlap.limit')}</p>
      <ImproveInfo title={t('info.sharedMachine.title')} testId="harness-improve-info-shared-machine" align="right">
        <p>{t('info.sharedMachine.body')}</p>
        <p>{t('info.sharedMachine.cannotSee')}</p>
      </ImproveInfo>
    </div>
  );
}

/** Keep, or Copy under managed settings, and Skip, which asks once between Not now and Never. */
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
  const tForm = useTranslations('settings.projectForm.actions');
  const [asking, setAsking] = useState(false);
  const copy = useCopyFeedback();
  const notNowHint = useId();
  const neverHint = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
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
          <Button variant="primary" size="md" busy={busy} busyLabel={tForm('saving')} data-testid="harness-improve-keep" onClick={onKeep}>
            {t('action.keep')}
          </Button>
        )}
        <Button variant="ghost" size="md" disabled={busy} aria-expanded={asking} data-testid="harness-improve-dismiss" onClick={() => setAsking((open) => !open)}>
          {t('action.dismiss')}
          <ChevronDown size={ICON_SIZE.sm} aria-hidden />
        </Button>
      </div>
      {asking ? (
        <div className="flex flex-col items-start gap-2" data-testid="harness-improve-dismiss-choice">
          <div className="flex flex-col items-start gap-1">
            <Button variant="outline" size="sm" disabled={busy} aria-describedby={notNowHint} data-testid="harness-improve-not-now" onClick={() => onDismiss('notNow')}>
              {t('action.notNow')}
            </Button>
            <span id={notNowHint} className={NOTE}>{t('action.notNowHint')}</span>
          </div>
          <div className="flex flex-col items-start gap-1">
            <Button variant="outline" size="sm" disabled={busy} aria-describedby={neverHint} data-testid="harness-improve-never" onClick={() => onDismiss('never')}>
              {t('action.never')}
            </Button>
            <span id={neverHint} className={NOTE}>{t('action.neverHint', { target: repoName })}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The selected proposal: its place and share, the finding in numbers, where it happened behind one
 * press, the note the agent would read and the two files it lands in with the bytes it adds at every
 * session start, the files as written behind one press, then Keep and Skip and how a Keep is judged.
 */
export function ImproveProposalDetail({
  state,
  proposal,
  rank,
  repoName,
  busy,
  refused,
  onKeep,
  onDismiss,
  t,
}: {
  state: HarnessImproveState;
  proposal: HarnessImproveProposal;
  rank: number;
  repoName: string;
  busy: boolean;
  /** Why the last Keep of this proposal was refused, once it was. */
  refused: { error: HarnessImproveWriteError | null } | null;
  onKeep: () => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
  t: ImproveT;
}) {
  const locale = useLocale();
  const rule = ruleText(t, proposal);
  const preview = keepPreview(proposal.file, rule);
  const unit = proposalUnit(proposal) === 'tokens' ? t('unit.context') : t('unit.turnTime');
  const facts = proposalFacts(proposal.kind, proposal.problem).map((fact) => ({
    key: fact.key,
    value: factValue(fact, locale),
    label: t(`facts.${proposal.kind}.${fact.key}`),
  }));
  const bytes = sessionStartBytes(state.loadedBytes, proposal.bytesAdded);
  const now = figureNow(state, proposal.kind);
  const sessions = evidenceSessions(proposal);
  return (
    <section data-testid="harness-improve-detail" data-kind={proposal.kind} aria-label={kindTitle(t, proposal.kind)} className="flex min-h-0 flex-1 flex-col">
      <InspectorLayout
        head={
          <div className="flex flex-col gap-1.5">
            <p className={KICKER} data-testid="harness-improve-kicker">{t('detail.kicker', { rank, unit, share: formatShare(proposal.cost.share, locale) })}</p>
            <h3 className={PANEL_TITLE}>{kindTitle(t, proposal.kind)}</h3>
          </div>
        }
        foot={
          <div className="flex flex-col gap-2.5">
            <ProposalActions proposal={proposal} managed={state.managed} repoName={repoName} busy={busy} onKeep={onKeep} onDismiss={onDismiss} t={t} />
            {refused ? (
              <p role="alert" data-testid="harness-improve-error" className="text-body text-[color:var(--color-status-warning)]">
                {writeErrorText(t, refused.error, proposal.file)}
              </p>
            ) : null}
            <p className={NOTE}>
              {t('proposal.scopePersonal')}
              {now === null ? null : <> {t('detail.measure', { figure: t(`figures.${proposal.kind}.name`), value: formatFigure(proposal.kind, now, locale) })}</>}
            </p>
          </div>
        }
      >
        <FactsStrip facts={facts} testId="harness-improve-problem" />
        <KindLimit proposal={proposal} t={t} />
        {proposal.evidence.length > 0 ? (
          <Disclosure summary={t(sessions.total > sessions.count ? 'detail.whereSome' : 'detail.where', sessions)} summaryTestId="harness-improve-evidence-toggle">
            <div className="pt-2">
              <EvidenceTable proposal={proposal} t={t} />
            </div>
          </Disclosure>
        ) : null}
        <div className="flex flex-col gap-2">
          <h4 className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{t('detail.reads')}</h4>
          <blockquote data-testid="harness-improve-rule" className="border-l-2 border-[color:var(--color-border-strong)] pl-3 text-body text-[color:var(--color-text-primary)]">
            {rule.body}
          </blockquote>
        </div>
        <ul className="flex flex-col gap-1 text-label" data-testid="harness-improve-files">
          <li className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <span aria-hidden className="text-[color:var(--color-success-text-a92)]">+</span>
            <span className="min-w-0 break-all font-mono text-[color:var(--color-text-primary)]">{proposal.file}</span>
            <span className="text-[color:var(--color-text-tertiary)]">{t('detail.newNote', { lines: preview.note.length })}</span>
          </li>
          <li className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <span aria-hidden className="text-[color:var(--color-success-text-a92)]">+</span>
            <span className="font-mono text-[color:var(--color-text-primary)]">{MEMORY_INDEX_FILE}</span>
            <span className="text-[color:var(--color-text-tertiary)]">{t('detail.indexLine')}</span>
          </li>
          <li className="flex flex-wrap items-baseline justify-between gap-x-3 pt-1" data-testid="harness-improve-adds">
            <span className="text-[color:var(--color-text-tertiary)]">{t('detail.perSession')}</span>
            <span className="tabular-nums text-[color:var(--color-text-primary)]">
              {t('detail.bytes', { bytes: formatBytes(proposal.bytesAdded, locale), from: formatBytes(bytes.from, locale), to: formatBytes(bytes.to, locale) })}
            </span>
          </li>
        </ul>
        <Disclosure summary={t('detail.raw')} summaryTestId="harness-improve-raw-toggle">
          <div className="pt-2">
            <ImproveDiff
              files={[
                { name: proposal.file, lines: preview.note, testId: 'harness-improve-preview-note' },
                { name: MEMORY_INDEX_FILE, lines: [preview.indexLine], testId: 'harness-improve-preview-index' },
              ]}
            />
          </div>
        </Disclosure>
        <LearningLine proposal={proposal} t={t} />
      </InspectorLayout>
    </section>
  );
}
