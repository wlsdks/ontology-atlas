import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { topologyProjectAddress } from '@/entities/project';
import type { HarnessImproveKind, HarnessImproveProposal, HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Button, buttonVariants, controlClass } from '@/shared/ui';
import { AgeFigure, SessionTally, sessionTallyFits } from '@/shared/ui/measure';
import { Link } from '@/shared/ui/routing/link';

import { conceptNameOf, forYouWaitingSince, waitAge, type ForYouAskRow, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { conceptLineOf, ROW_GLYPH, useRowTitle } from './ForYouQueue';
import { evidenceFigure, evidenceLineOf, formatBytes, keepRefusalOf, kindTitle, problemOf, ruleOf, type ImproveT } from './harness-text';

/** Evidence sessions the open evidence line lists. */
const EVIDENCE_SHOWN = 5;
/** Stands in for the age while a sentence is split around it, so the age alone can wear its ink. */
const AGE_SLOT = '\u0000';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const PRIMARY = 'text-[color:var(--color-text-primary)]';
/** The one surface on a stage: the thing that would change. */
const ARTIFACT = 'mt-2 rounded-panel bg-[color:var(--color-elevated)] px-7 py-6';
/** Buttons wear the system's heights; the key a button answers to sits on it. */
const KEY_MARK = 'rounded-micro px-1 font-mono text-caption leading-label opacity-55 ring-1 ring-current ring-inset';
/** A button with its key: the key sits 10px after the label. */
const KEYED = 'gap-2.5';
/**
 * The stage's second answer (Not now, Show on the map): a filled plane with no edge, one form for
 * both, so the primary button stays the only one that stands out.
 */
const QUIET_BUTTON = cn(
  buttonVariants({ variant: 'outline', size: 'sm' }),
  'border-transparent bg-[color:var(--color-overlay-2)] shadow-none hover:border-transparent hover:bg-[color:var(--color-overlay-3)] active:shadow-none',
);

/** A Keep pressed here: which proposal is being kept, and why each refused one was not. */
export interface ForYouKeepState {
  keeping: HarnessImproveKind | null;
  refused: ReadonlyMap<HarnessImproveKind, HarnessImproveWriteError | null>;
}

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  /** Not now, for a Harness proposal; absent where the page cannot set one aside. */
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  /** Improve's Keep, for a Harness proposal; absent where Improve would not offer it, so the stage opens Improve. */
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState?: ForYouKeepState;
  /** Claude Code's memory folder, named on the new file; `null` when Improve has not said. */
  memoryPath?: string | null;
}

/**
 * One decision, the same anatomy for every kind: who and how long, the ask in one line, the thing
 * that would change as the stage's one surface, what yes and no each do with each button under its
 * own consequence, and one evidence line.
 */
const NO_KEEP: ForYouKeepState = { keeping: null, refused: new Map() };

export function ForYouStage({ row, nowMs, onOpen, onNotNow, onKeep, keepState = NO_KEEP, memoryPath = null }: StageProps) {
  const title = useRowTitle()(row);
  return (
    <section data-testid="for-you-detail" data-row-kind={row.kind} aria-label={title} className="@container/stage flex w-full max-w-[56rem] min-w-0 flex-col">
      {row.kind === 'harness' ? <HarnessStage proposal={row.proposal} row={row} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} memoryPath={memoryPath} /> : null}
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
function Consequence({ when, then, action, quiet = false, testId }: { when: string; then: string; action?: ReactNode; quiet?: boolean; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col items-start">
      <h4 className={cn('text-body leading-body', quiet ? cn('font-normal', TERTIARY) : cn('font-[var(--font-weight-emphasis)]', SECONDARY))}>{when}</h4>
      <p className={cn('mt-1 break-keep text-body-lg leading-body-lg', SECONDARY)}>{then}</p>
      {action ? <div className="mt-auto pt-4">{action}</div> : null}
    </div>
  );
}

/** Yes and no side by side; `after` sets it closer, under the button that already decides it. */
function Pair({ children, after = false }: { children: ReactNode; after?: boolean }) {
  return <div className={cn('grid gap-8 @min-[36rem]/stage:grid-cols-2 @min-[36rem]/stage:gap-10', after ? 'mt-5' : 'mt-8')}>{children}</div>;
}

/**
 * The evidence line: one hairline above it, folded to a line unless it says no more. A figure in it
 * (`clamp` off) keeps its whole height while folded.
 */
function Why({ label, children, more, clamp = true }: { label: string; children: ReactNode; more?: ReactNode; clamp?: boolean }) {
  const t = useTranslations('forYou');
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div data-testid="for-you-why" className={cn('mt-8 border-t border-[color:var(--color-divider)] pt-3 text-body leading-body', TERTIARY)}>
      <div className="flex min-w-0 items-start gap-2.5">
        <b className={cn('flex-none font-[var(--font-weight-signature)]', SECONDARY)}>{label}</b>
        <div data-testid="for-you-evidence" className={cn('min-w-0 flex-1 break-keep', more && !open && clamp && 'line-clamp-1')}>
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
            <ChevronDown aria-hidden data-testid="for-you-why-mark" className={cn('ml-1 inline size-3.5 align-[-0.15em] transition-transform duration-[var(--motion-base)] motion-reduce:transition-none', open && 'rotate-180')} />
          </button>
        ) : null}
      </div>
      {more && open ? <div id={bodyId} className="pt-2.5">{more}</div> : null}
    </div>
  );
}

function HarnessStage({
  proposal,
  row,
  nowMs,
  onOpen,
  onNotNow,
  onKeep,
  keepState,
  memoryPath,
}: {
  proposal: HarnessImproveProposal;
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
  memoryPath: string | null;
}) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const locale = useLocale();
  const rule = ruleOf(tImprove, proposal.kind);
  const title = kindTitle(tImprove, proposal.kind);
  const since = forYouWaitingSince(row);
  const refused = keepState.refused.has(proposal.kind) ? { error: keepState.refused.get(proposal.kind) ?? null } : null;
  return (
    <>
      <Who glyph="harness" name={t('groupHarness')} when={since === null ? null : <span className={SECONDARY}>{t('ago', { age: waitAge(Math.max(0, nowMs - since), locale) })}</span>} />
      <Ask>{t('decide.harness', { title })}</Ask>
      <ArtifactLabel>{t('artifact.harness')}</ArtifactLabel>
      <div data-testid="for-you-artifact" className={ARTIFACT}>
        <div className={cn('mb-3 flex justify-between gap-4 text-label leading-label', TERTIARY)}>
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{proposal.file}</span>
          <span data-testid="for-you-new-file" title={memoryPath ?? undefined} className="flex-none">
            {t('artifact.newFile')}
          </span>
        </div>
        <p data-testid="for-you-rule" className={cn('break-keep text-display leading-prose', PRIMARY)}>{rule.body}</p>
      </div>
      <p className="sr-only">{t(onKeep ? 'keys' : 'keysOpen')}</p>
      <Pair>
        <Consequence
          testId="for-you-yes"
          when={t('consequence.keep.when')}
          then={t('consequence.keep.then')}
          action={
            onKeep ? (
              <Button
                variant="primary"
                size="sm"
                className={KEYED}
                data-testid="for-you-action"
                data-action="keep"
                data-kind={proposal.kind}
                disabled={keepState.keeping !== null}
                // The press keeps the proposal this button was drawn for; a double click's second press keeps nothing.
                onClick={(event) => {
                  if (event.detail <= 1) onKeep(proposal);
                }}
              >
                {t('action.keep')}
                <KeyMark>↵</KeyMark>
              </Button>
            ) : (
              <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" data-action="improve" onClick={() => onOpen(row)}>
                {t('action.improve')}
                <KeyMark>↵</KeyMark>
              </Button>
            )
          }
        />
        <Consequence
          testId="for-you-no"
          when={t('consequence.notNow.when')}
          then={t('consequence.notNow.then')}
          action={
            onNotNow ? (
              <Button variant="outline" size="sm" className={cn(QUIET_BUTTON, KEYED)} data-testid="for-you-not-now" disabled={keepState.keeping !== null} onClick={() => onNotNow(proposal)}>
                {t('action.notNow')}
                <KeyMark>N</KeyMark>
              </Button>
            ) : null
          }
        />
      </Pair>
      {refused ? (
        <p role="alert" data-testid="for-you-refused" className="mt-4 break-keep text-body leading-body text-[color:var(--color-status-warning)]">
          {keepRefusalOf(tImprove, refused.error, proposal.file)}
        </p>
      ) : null}
      <Why label={t('why.evidence')} more={<EvidenceSessions proposal={proposal} t={tImprove} />} clamp={!tallied(proposal)}>
        <EvidenceLine proposal={proposal} />
      </Why>
    </>
  );
}

/**
 * Whether the finding is drawn as a session tally: only where its count and total both count
 * sessions (today a long session) and they fit one; any other finding is a sentence.
 */
function tallied(proposal: HarnessImproveProposal): boolean {
  return proposal.kind === 'longSession' && sessionTallyFits(proposal.problem.count, proposal.problem.total);
}

/** The finding at a glance: its sessions as a tally where they fit one, else one sentence. */
function EvidenceLine({ proposal }: { proposal: HarnessImproveProposal }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const locale = useLocale();
  const { count, total } = proposal.problem;
  if (tallied(proposal) && count !== null && total !== null) {
    const name = t('tally.longSession');
    return (
      <SessionTally
        count={count}
        total={total}
        overLabel={name}
        restLabel={t('tally.rest')}
        caption={t('tally.caption', { name, trigger: tImprove('kinds.longSession.trigger') })}
      />
    );
  }
  return <>{evidenceLineOf(t, tImprove, proposal, locale)}</>;
}

/** The whole finding, what the note adds to every session start, then up to five sessions it showed in. */
function EvidenceSessions({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const tForYou = useTranslations('forYou');
  const locale = useLocale();
  const format = useFormatter();
  const shown = proposal.evidence.slice(0, EVIDENCE_SHOWN);
  return (
    <div className="flex flex-col gap-2">
      <p className="break-keep">{problemOf(t, proposal, locale)}</p>
      <p data-testid="for-you-bytes" className="break-keep tabular-nums">{tForYou('why.bytes', { bytes: formatBytes(proposal.bytesAdded, locale) })}</p>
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
    <Link {...topologyProjectAddress(slug)} data-testid="for-you-map" className={QUIET_BUTTON}>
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
        <div className={cn('mb-3 flex justify-between gap-4 text-label leading-label', TERTIARY)}>
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{row.slug}</span>
          {row.line !== null ? <span data-testid="for-you-line" className="flex-none tabular-nums">{t('questionLine', { line: row.line })}</span> : null}
        </div>
        {/* The gutter holds the opening quote mark, hung left of the question. */}
        <div className="grid grid-cols-[2.2rem_minmax(0,1fr)]">
          <span aria-hidden />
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
      <Why label={t('why.concept')}>{conceptLineOf(row) ?? concept}</Why>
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

/**
 * How long the agent has been stopped, in whole minutes, its figure in amber, moving once a minute
 * while the stage shows it. A Claude Code session's start is when Atlas first saw it waiting, so it
 * says "over" that.
 */
function StopClock({ since, atLeast = false }: { since: number; atLeast?: boolean }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useTimeout(() => setNow(Date.now()), { at: now + 60_000 - (Math.max(0, now - since) % 60_000) });
  const waited = Math.max(0, now - since);
  const [before = '', after = ''] = t(atLeast ? 'stoppedForAtLeast' : 'stoppedFor', { age: AGE_SLOT }).split(AGE_SLOT);
  return (
    <span data-testid="for-you-stop-clock" className="flex items-baseline gap-2">
      <span aria-hidden className="size-2 self-center rounded-full bg-[color:var(--workshop-watch)]" />
      <span className="whitespace-pre">
        {before}
        <AgeFigure minutes={waited / 60_000} label={waitAge(waited, locale)} tone="watch" className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]" />
        {after}
      </span>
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
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
          {t('action.conversation')}
          <KeyMark>↵</KeyMark>
        </Button>
        <span className={cn('text-body leading-body', SECONDARY)}>{t('askInCard')}</span>
      </div>
      {/* What each answer does, as description: the answer itself is given on the conversation's card. */}
      <Pair after>
        <Consequence quiet testId="for-you-yes" when={t('consequence.allow.when')} then={t('consequence.allow.then', { agent: row.agent })} />
        <Consequence quiet testId="for-you-no" when={t('consequence.reject.when')} then={t('consequence.reject.then', { agent: row.agent })} />
      </Pair>
      {row.request ? (
        <Why label={t('why.request')}>
          “{row.request}”
        </Why>
      ) : null}
    </>
  );
}

/**
 * A Claude Code session waiting in a worktree. Atlas never reads what it asks (decision 37ad7ca2),
 * so the stage holds what the session list already says: where, which tool, what it waits for and
 * since when, and what opening it or leaving it does.
 */
function SessionStage({ row, title, onOpen }: { row: ForYouSessionRow; title: string; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  return (
    <>
      <Who glyph="agents" name="Claude Code" detail={row.worktree} />
      <Ask>{title}</Ask>
      <div data-testid="for-you-artifact" className={cn(ARTIFACT, 'mt-7')}>
        <div className={cn('mb-3 flex justify-between gap-4 text-label leading-label', TERTIARY)}>
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{row.worktree}</span>
          <span className="flex-none">Claude Code</span>
        </div>
        <p className={cn('break-keep text-display leading-display', PRIMARY)}>{t(`session.state.${row.state}`)}</p>
        <div className={cn('mt-3 text-body-lg leading-body-lg', SECONDARY)}>
          <StopClock since={row.firstSeenMs} atLeast />
        </div>
      </div>
      <Pair>
        <Consequence
          testId="for-you-yes"
          when={t('consequence.workshop.when')}
          then={t('consequence.workshop.then')}
          action={
            <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
              {t('action.workshop')}
              <KeyMark>↵</KeyMark>
            </Button>
          }
        />
        <Consequence testId="for-you-no" when={t('consequence.wait.when')} then={t('consequence.wait.then')} />
      </Pair>
      <Why label={t('why.evidence')}>
        <span data-testid="for-you-advice">{t('session.unread')}</span>
      </Why>
    </>
  );
}
