import { useEffect, useId, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { sessionStartBytes } from '@/entities/harness-improve';
import { topologyProjectAddress } from '@/entities/project';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Button, buttonVariants, controlClass } from '@/shared/ui';
import { AgeFigure, CountPips } from '@/shared/ui/measure';
import { Link } from '@/shared/ui/routing/link';

import { conceptNameOf, forYouWaitingSince, waitAge, type ForYouAskRow, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { conceptLineOf, ROW_GLYPH, useRowTitle } from './ForYouQueue';
import { evidenceFigure, formatBytes, formatShare, indexLineOf, kindTitle, MEMORY_INDEX_FILE, problemOf, ruleOf, shareUnitOf, type ImproveT } from './harness-text';

/** Evidence sessions the open evidence line lists. */
const EVIDENCE_SHOWN = 5;
/** Pips stand for sessions only up to this many; past it the figures stand alone (`PIPS_SHOWN`). */
const PIPS_UP_TO = 12;

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const PRIMARY = 'text-[color:var(--color-text-primary)]';
/** The one surface on a stage: the thing that would change. */
const ARTIFACT = 'mt-2 rounded-panel bg-[color:var(--color-elevated)] px-7 py-6';
/** Buttons wear the system's heights; the key a button answers to sits on it. */
const KEY_MARK = 'rounded-micro px-1 font-mono text-caption leading-label opacity-55 ring-1 ring-current ring-inset';
/** A button with its key: the key sits 10px after the label. */
const KEYED = 'gap-2.5';

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  /** Not now, for a Harness proposal; absent where the page cannot set one aside. */
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  /** What Claude Code reads at session start now; `null` before Improve has read. */
  loadedBytes?: number | null;
}

/**
 * One decision, the same anatomy for every kind: who and how long, the ask in one line, the thing
 * that would change as the stage's one surface, what yes and no each do with each button under its
 * own consequence, and one evidence line.
 */
export function ForYouStage({ row, nowMs, onOpen, onNotNow, loadedBytes = null }: StageProps) {
  const title = useRowTitle()(row);
  return (
    <section data-testid="for-you-detail" data-row-kind={row.kind} aria-label={title} className="@container/stage flex w-full max-w-[56rem] min-w-0 flex-col">
      {row.kind === 'harness' ? <HarnessStage proposal={row.proposal} row={row} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} loadedBytes={loadedBytes} /> : null}
      {row.kind === 'question' ? <QuestionStage row={row} onOpen={onOpen} /> : null}
      {row.kind === 'kept' ? <KeptStage row={row} onOpen={onOpen} /> : null}
      {row.kind === 'ask' ? <AskStage row={row} onOpen={onOpen} /> : null}
      {row.kind === 'session' ? <SessionStage row={row} title={title} onOpen={onOpen} /> : null}
    </section>
  );
}

function Who({ glyph, name, detail, when }: { glyph: (typeof ROW_GLYPH)[ForYouRow['kind']]; name: ReactNode; detail?: string | null; when?: ReactNode }) {
  return (
    <div data-testid="for-you-who" className={cn('flex min-w-0 items-center gap-2.5 pt-2 text-body leading-body', TERTIARY)}>
      <AtlasIcon name={glyph} className="size-5 flex-none" />
      <span className="min-w-0 break-keep">
        <b className={cn('font-[var(--font-weight-signature)]', SECONDARY)}>{name}</b>
        {detail ? <> · {detail}</> : null}
      </span>
      {when ? <span className="ml-auto flex flex-none items-center gap-2 tabular-nums">{when}</span> : null}
    </div>
  );
}

function Ask({ children }: { children: ReactNode }) {
  return (
    <p data-testid="for-you-ask" className={cn('mt-4 break-keep text-title leading-title font-[var(--font-weight-emphasis)]', PRIMARY)}>
      {children}
    </p>
  );
}

function ArtifactLabel({ children }: { children: ReactNode }) {
  return <p className={cn('mt-7 text-body leading-body', TERTIARY)}>{children}</p>;
}

function KeyMark({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden className={KEY_MARK}>
      {children}
    </kbd>
  );
}

/**
 * One side of the decision: what it does, then the button that does it. The button sits at the
 * column's foot, so both buttons share a line however long either sentence runs.
 */
function Consequence({ when, then, figure, action, testId }: { when: string; then: string; figure?: ReactNode; action?: ReactNode; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col items-start">
      <h4 className={cn('text-body leading-body font-[var(--font-weight-emphasis)]', SECONDARY)}>{when}</h4>
      <p className={cn('mt-1 break-keep text-body-lg leading-body-lg', SECONDARY)}>{then}</p>
      {figure ? <div className="mt-3">{figure}</div> : null}
      {action ? <div className="mt-auto pt-4">{action}</div> : null}
    </div>
  );
}

function Pair({ children }: { children: ReactNode }) {
  return <div className="mt-8 grid gap-8 @min-[36rem]/stage:grid-cols-2 @min-[36rem]/stage:gap-10">{children}</div>;
}

/** The evidence line: one hairline above it, folded to a line unless it says no more. */
function Why({ label, children, more }: { label: string; children: ReactNode; more?: ReactNode }) {
  const t = useTranslations('forYou');
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div data-testid="for-you-why" className={cn('mt-8 border-t border-[color:var(--color-divider)] pt-3 text-body leading-body', TERTIARY)}>
      <div className="flex min-w-0 items-baseline gap-2.5">
        <b className={cn('flex-none font-[var(--font-weight-signature)]', SECONDARY)}>{label}</b>
        <div data-testid="for-you-evidence" className={cn('min-w-0 flex-1 break-keep', more && !open && 'line-clamp-1')}>
          {children}
        </div>
        {more ? (
          <button
            type="button"
            data-testid="for-you-why-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((was) => !was)}
            className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'flex-none' })}
          >
            {t(open ? 'why.close' : 'why.open')}
          </button>
        ) : null}
      </div>
      {more && open ? <div id={bodyId} className="pt-2.5">{more}</div> : null}
    </div>
  );
}

function HarnessStage({ proposal, row, nowMs, onOpen, onNotNow, loadedBytes }: { proposal: HarnessImproveProposal; row: ForYouRow; nowMs: number; onOpen: (row: ForYouRow) => void; onNotNow?: (proposal: HarnessImproveProposal) => void; loadedBytes: number | null }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const locale = useLocale();
  const rule = ruleOf(tImprove, proposal.kind);
  const title = kindTitle(tImprove, proposal.kind);
  const since = forYouWaitingSince(row);
  const bytes = formatBytes(proposal.bytesAdded, locale);
  return (
    <>
      <Who glyph="harness" name={t('groupHarness')} when={since === null ? null : <span className={SECONDARY}>{t('waited', { age: waitAge(Math.max(0, nowMs - since), locale) })}</span>} />
      <Ask>{t('decide.harness', { title })}</Ask>
      <ArtifactLabel>{t('artifact.harness')}</ArtifactLabel>
      <div data-testid="for-you-artifact" className={ARTIFACT}>
        <div className={cn('mb-3 flex justify-between gap-4 text-label leading-label', TERTIARY)}>
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{proposal.file}</span>
          <span data-testid="for-you-bytes" className="flex-none tabular-nums">{t('artifact.adds', { bytes })}</span>
        </div>
        <p data-testid="for-you-rule" className={cn('break-keep text-display leading-prose', PRIMARY)}>{rule.body}</p>
        <p className={cn('mt-4 text-label leading-label [overflow-wrap:anywhere]', TERTIARY)}>
          {t('artifact.indexLine', { file: MEMORY_INDEX_FILE })} <code className={cn('font-mono', SECONDARY)}>{indexLineOf(proposal.file, rule)}</code>
        </p>
      </div>
      <Pair>
        <Consequence
          testId="for-you-yes"
          when={t('consequence.keep.when')}
          then={t('consequence.keep.then', { bytes })}
          figure={loadedBytes === null ? null : <LoadPair loadedBytes={loadedBytes} bytesAdded={proposal.bytesAdded} />}
          action={
            <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
              {t('action.improve')}
              <KeyMark>↵</KeyMark>
            </Button>
          }
        />
        <Consequence
          testId="for-you-no"
          when={t('consequence.notNow.when')}
          then={t('consequence.notNow.then')}
          action={
            onNotNow ? (
              <Button variant="outline" size="sm" className={KEYED} data-testid="for-you-not-now" onClick={() => onNotNow(proposal)}>
                {t('action.notNow')}
                <KeyMark>N</KeyMark>
              </Button>
            ) : null
          }
        />
      </Pair>
      <Why label={t('why.evidence')} more={<EvidenceSessions proposal={proposal} t={tImprove} />}>
        <EvidenceLine proposal={proposal} t={tImprove} />
      </Why>
    </>
  );
}

/** What Claude Code reads at session start now and after a Keep, the after figure stronger. */
function LoadPair({ loadedBytes, bytesAdded }: { loadedBytes: number; bytesAdded: number }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const { from, to } = sessionStartBytes(loadedBytes, bytesAdded);
  return (
    <p data-testid="for-you-load" className={cn('flex flex-wrap items-baseline gap-x-2 text-label leading-label tabular-nums', TERTIARY)}>
      <span>{t('artifact.loaded')}</span>
      <span>
        {formatBytes(from, locale)} → <b className={cn('font-[var(--font-weight-emphasis)]', PRIMARY)}>{formatBytes(to, locale)}</b>
      </span>
    </p>
  );
}

/**
 * The finding at a glance: the sessions it showed in as pips against all of them (numbers alone
 * past twelve), the kind's condition, and its share of the week. A kind that counts no sessions
 * out of a total says its finding in its own sentence.
 */
function EvidenceLine({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const tForYou = useTranslations('forYou');
  const locale = useLocale();
  const { count, total } = proposal.problem;
  const share = tForYou('why.share', { unit: shareUnitOf(t, proposal), share: formatShare(proposal.cost.share, locale) });
  if (count === null || total === null || total <= 0) return <>{problemOf(t, proposal, locale)}</>;
  return (
    <span className="inline-flex max-w-full items-baseline gap-x-2">
      {total <= PIPS_UP_TO ? <CountPips count={count} limit={total} className="self-center" /> : null}
      <span className="flex-none tabular-nums">{tForYou('why.sessions', { count, total })}</span>
      <span className="min-w-0 truncate">{t(`kinds.${proposal.kind}.trigger`)}</span>
      <span aria-hidden>·</span>
      <span className={cn('flex-none tabular-nums', SECONDARY)}>{share}</span>
    </span>
  );
}

/** The whole finding, then up to five sessions it showed in. */
function EvidenceSessions({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const shown = proposal.evidence.slice(0, EVIDENCE_SHOWN);
  return (
    <div className="flex flex-col gap-2">
      <p className="break-keep">{problemOf(t, proposal, locale)}</p>
      {shown.length ? (
        <ul data-testid="for-you-evidence-sessions" className="flex flex-col gap-0.5 tabular-nums">
          {shown.map((session) => (
            <li key={`${session.session8}-${session.atMs}-${session.agent ?? ''}`} className="flex flex-wrap gap-x-3">
              <span className={cn('font-mono', SECONDARY)}>{session.session8}</span>
              <span>{format.dateTime(new Date(session.atMs), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              <span className={SECONDARY}>{evidenceFigure(t, proposal.kind, session.figure, locale)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The document a question or kept concept sits in, on the map. */
function MapLink({ slug }: { slug: string }) {
  const t = useTranslations('forYou');
  return (
    <Link {...topologyProjectAddress(slug)} data-testid="for-you-map" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
      {t('action.map')}
    </Link>
  );
}

function QuestionStage({ row, onOpen }: { row: ForYouQuestionRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const concept = conceptNameOf(row);
  return (
    <>
      <Who glyph="unknowns" name={t('groupQuestions')} detail={conceptLineOf(row)} />
      <Ask>{t('decide.question', { concept })}</Ask>
      <ArtifactLabel>{t('artifact.question')}</ArtifactLabel>
      <div data-testid="for-you-artifact" className={ARTIFACT}>
        <p className={cn('mb-3 font-mono text-label leading-label [overflow-wrap:anywhere]', TERTIARY)}>{row.slug}</p>
        <div className="grid grid-cols-[2.2rem_minmax(0,1fr)]">
          <span className="pt-2 font-mono text-caption leading-caption tabular-nums text-[color:var(--color-text-quaternary)]">{row.line ?? ''}</span>
          <blockquote data-testid="for-you-quote" className={cn('relative break-keep text-hero leading-hero', PRIMARY)}>
            <span aria-hidden className="absolute -ml-[0.5em] text-[color:var(--color-text-quaternary)]">“</span>
            {row.statement}
            <span aria-hidden className="text-[color:var(--color-text-quaternary)]">”</span>
          </blockquote>
        </div>
      </div>
      <Pair>
        <Consequence
          testId="for-you-yes"
          when={t('consequence.answer.when')}
          then={t('consequence.answer.then')}
          action={
            <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
              {t('action.unknowns')}
              <KeyMark>↵</KeyMark>
            </Button>
          }
        />
        <Consequence testId="for-you-no" when={t('consequence.leave.when')} then={t('consequence.leave.then')} action={<MapLink slug={row.slug} />} />
      </Pair>
      <Why label={t('why.concept')}>{[conceptLineOf(row) ?? concept, t('question.noAdvice')].join(' · ')}</Why>
    </>
  );
}

function KeptStage({ row, onOpen }: { row: ForYouKeptRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const concept = conceptNameOf(row);
  return (
    <>
      <Who glyph="unknowns" name={t('groupQuestions')} detail={row.domain} />
      <Ask>{t('decide.kept', { concept })}</Ask>
      <ArtifactLabel>{t('artifact.kept')}</ArtifactLabel>
      <div data-testid="for-you-artifact" className={ARTIFACT}>
        <p className={cn('mb-3 font-mono text-label leading-label [overflow-wrap:anywhere]', TERTIARY)}>{row.slug}</p>
        <p data-testid="for-you-advice" className={cn('break-keep text-body-lg leading-body-lg', SECONDARY)}>
          {row.note ? t('kept.note', { note: row.note }) : t('kept.noNote')}
        </p>
        {row.questions.length ? (
          <ul data-testid="for-you-evidence" className="mt-4 flex flex-col gap-3">
            {row.questions.map((question, index) => (
              <li key={index} className={cn('break-keep text-display leading-hero', PRIMARY)}>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">“</span>
                {question}
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">”</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
          {t('action.document')}
          <KeyMark>↵</KeyMark>
        </Button>
        <MapLink slug={row.slug} />
      </div>
    </>
  );
}

/** Minutes and seconds since the agent stopped, in amber, moving once a second while the stage shows it. */
function StopClock({ since }: { since: number }) {
  const t = useTranslations('forYou');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const hours = Math.floor(seconds / 3600);
  const pad = (value: number) => String(value).padStart(2, '0');
  const clock = hours > 0 ? `${hours}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}` : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
  return (
    <span data-testid="for-you-stop-clock" className="flex items-baseline gap-2">
      <span aria-hidden className="size-2 self-center rounded-full bg-[color:var(--workshop-watch)]" />
      <span>{t('stoppedFor')}</span>
      <AgeFigure minutes={seconds / 60} label={clock} tone="watch" className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]" />
    </span>
  );
}

function AskStage({ row, onOpen }: { row: ForYouAskRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  return (
    <>
      <Who glyph="agents" name={row.agent} when={<StopClock since={row.since} />} />
      <Ask>{t(`decide.${row.action}`)}</Ask>
      {row.target ? (
        <>
          <ArtifactLabel>{t(`artifact.${row.action}`, { agent: row.agent })}</ArtifactLabel>
          <div data-testid="for-you-artifact" className="mt-2.5 rounded-panel bg-[color:var(--color-canvas)] px-6.5 py-5.5 font-mono ring-1 ring-[color:var(--color-divider)] ring-inset">
            <p className={cn('text-display leading-display [overflow-wrap:anywhere]', PRIMARY)}>
              {row.action === 'execute' ? <span aria-hidden className="mr-3.5 text-[color:var(--color-text-quaternary)]">$</span> : null}
              {row.target}
            </p>
          </div>
        </>
      ) : null}
      <Pair>
        <Consequence testId="for-you-yes" when={t('consequence.allow.when')} then={t('consequence.allow.then', { agent: row.agent })} />
        <Consequence testId="for-you-no" when={t('consequence.reject.when')} then={t('consequence.reject.then', { agent: row.agent })} />
      </Pair>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
          {t('action.conversation')}
          <KeyMark>↵</KeyMark>
        </Button>
        <span className={cn('text-label leading-label', TERTIARY)}>{t('askInCard')}</span>
      </div>
      {row.request ? (
        <Why label={t('why.request')}>
          “{row.request}”
        </Why>
      ) : null}
    </>
  );
}

function SessionStage({ row, title, onOpen }: { row: ForYouSessionRow; title: string; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  return (
    <>
      <Who glyph="agents" name={row.worktree} when={<StopClock since={row.firstSeenMs} />} />
      <Ask>{title}</Ask>
      <p data-testid="for-you-advice" className={cn('mt-7 break-keep text-body-lg leading-body-lg', SECONDARY)}>{t('session.unread')}</p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
          {t('action.workshop')}
          <KeyMark>↵</KeyMark>
        </Button>
      </div>
    </>
  );
}
