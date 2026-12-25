import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { useUntoldPhrase, type ToReviewCounts } from '@/features/vault-ontology';
import type { HarnessImproveKind, HarnessImproveVerdict } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { buttonVariants } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { StateDot } from '@/shared/ui/measure';
import { Link } from '@/shared/ui/routing/link';

import type { ForYouLedger } from '../model/use-for-you-sources';
import { changeLineOf, kindTitle, WATCH_SESSIONS } from './harness-text';
import { MONO, PaneScroll, PRIMARY, SECONDARY, TERTIARY } from './stage-parts';

/** Centres the page, the free height split 2 above and 3 below. */
const CENTRE = "flex flex-col items-center before:flex-[2_0_0] before:content-[''] after:flex-[3_0_0] after:content-['']";

/** Decisions the ledger lists, the newest first. */
const LEDGER_SHOWN = 5;

/** A figure inside a calm sentence: the sentence's size, the figure's weight and ink. */
const FIGURE = (chunks: ReactNode) => <b className="font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{chunks}</b>;

export interface CalmProps {
  nowMs: number;
  /** Worktree names of the sessions working now; `null` when the list is not read. */
  working: readonly string[] | null;
  /** The folder's concept count when the documents were read; `null` otherwise. */
  documents: number | null;
  ledger: ForYouLedger | null;
  /** What Review lists or could not tell; with any, the page points there instead of saying nothing is left. */
  toReview: ToReviewCounts | null;
  /** The lines naming sources that could not be read, drawn instead of the calm sentence. */
  notRead: ReactNode;
}

type LedgerEntry =
  | { kind: 'kept'; key: string; atMs: number; proposal: HarnessImproveKind; before: number | null; after: number | null; watching: number | null; verdict: HarnessImproveVerdict | null; sessions: number | null }
  | { kind: 'notNow'; key: string; atMs: number; proposal: HarnessImproveKind }
  | { kind: 'never'; key: string; atMs: number; proposal: HarnessImproveKind };

/** Nothing waits: what is still running, what was read, and what was decided before, each in a sentence. */
export function ForYouCalm({ nowMs, working, documents, ledger, toReview, notRead }: CalmProps) {
  const t = useTranslations('forYou');
  const untoldPhrase = useUntoldPhrase();
  const left = toReview === null || toReview.kind === 'none' ? null : toReview;
  const format = useFormatter();
  const checked = ledger?.checkedAtMs ?? null;
  const facts = [
    working !== null
      ? {
          key: 'working',
          said: (
            <>
              <Sentence>{t.rich('calmFacts.working', { running: working.length, b: FIGURE })}</Sentence>
              {working.length ? (
                <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2">
                  {working.map((name) => (
                    <li key={name}>
                      <StateDot tone="live" className={cn(MONO, TERTIARY)}>
                        {name}
                      </StateDot>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ),
        }
      : null,
    documents !== null ? { key: 'questions', said: <Sentence>{t.rich('calmFacts.questions', { read: documents, open: 0, b: FIGURE })}</Sentence> } : null,
    checked !== null ? { key: 'checked', said: <Sentence>{t.rich('calmFacts.checked', { when: checkedText(checked, nowMs, format, t), b: FIGURE })}</Sentence> } : null,
  ].filter((fact) => fact !== null);
  const entries = ledgerEntries(ledger);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneScroll focusable className="flex-1 px-[var(--for-you-gutter)]">
        <div className={cn(CENTRE, 'min-h-full py-6')}>
          <div data-testid="for-you-calm-page" className="w-full max-w-[70rem]">
            {notRead ?? (
              <>
                <h2 data-testid="for-you-calm" className={cn('break-keep text-hero leading-hero-lg font-[var(--font-weight-signature)]', PRIMARY)}>
                  {left === null ? t('calm') : left.kind === 'due' ? t('toReview.title', { count: left.total }) : t('toReview.untold', { count: left.untold })}
                </h2>
                <p className={cn('mt-1.5 break-keep text-body-lg leading-body-lg', TERTIARY)}>{t(left ? 'toReview.body' : 'calmBody')}</p>
                {left?.kind === 'due' && left.untold > 0 ? <p data-testid="for-you-untold" className={cn('mt-1.5 break-keep text-body-lg leading-body-lg', TERTIARY)}>{untoldPhrase(left.untold)}</p> : null}
                {left ? (
                  <Link {...DESTINATION_ADDRESS.changes} data-testid="for-you-to-review" className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'mt-5')}>
                    {t('toReview.open')}
                  </Link>
                ) : null}
              </>
            )}
            {facts.length || entries.length ? (
              <div className="mt-10 grid gap-10 @min-[1101px]/for-you:grid-cols-2 @min-[1421px]/for-you:gap-14">
                {facts.length ? (
                  <section>
                    <CalmHeading>{t('calmFacts.title')}</CalmHeading>
                    <ul>
                      {facts.map((fact) => (
                        <li key={fact.key} data-testid={`for-you-calm-${fact.key}`} className={CALM_ROW}>
                          {fact.said}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {entries.length ? <Ledger entries={entries} /> : null}
              </div>
            ) : null}
          </div>
        </div>
      </PaneScroll>
    </div>
  );
}

/** A row under its divider, on either side of the calm page. */
const CALM_ROW = 'border-b border-[color:var(--color-divider)] py-3';

function CalmHeading({ id, count, children }: { id?: string; count?: number; children: ReactNode }) {
  return (
    <h3 id={id} className={cn('mb-2 text-label leading-label font-[var(--font-weight-emphasis)]', SECONDARY)}>
      {children}
      {count === undefined ? null : <span className={cn('ml-2 font-normal tabular-nums', TERTIARY)}>{count}</span>}
    </h3>
  );
}

function Sentence({ children }: { children: ReactNode }) {
  return <p className={cn('break-keep text-body-lg leading-body-lg', SECONDARY)}>{children}</p>;
}

function checkedText(atMs: number, nowMs: number, format: ReturnType<typeof useFormatter>, t: ReturnType<typeof useTranslations<'forYou'>>): string {
  const at = new Date(atMs);
  const day = (date: Date) => format.dateTime(date, { year: 'numeric', month: 'numeric', day: 'numeric' });
  const time = format.dateTime(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  // The day in the page's own time zone, so "today" is the person's today.
  return day(at) === day(new Date(nowMs)) ? t('calmFacts.todayAt', { time }) : format.dateTime(at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function ledgerEntries(ledger: ForYouLedger | null): LedgerEntry[] {
  if (!ledger) return [];
  const kept = ledger.kept.map((row): LedgerEntry => ({
    kind: 'kept',
    key: `kept:${row.keepId}`,
    atMs: row.atMs,
    proposal: row.kind,
    before: row.before,
    after: row.after,
    watching: row.watching,
    verdict: row.verdict?.kind ?? null,
    sessions: row.verdict ? row.verdict.sessions : row.watching,
  }));
  const dismissed = ledger.dismissed.map((row): LedgerEntry => ({ kind: row.mode === 'never' ? 'never' : 'notNow', key: `${row.mode}:${row.kind}`, atMs: row.atMs, proposal: row.kind }));
  return [...kept, ...dismissed].sort((a, b) => b.atMs - a.atMs).slice(0, LEDGER_SHOWN);
}

function Ledger({ entries }: { entries: readonly LedgerEntry[] }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const format = useFormatter();
  const date = (atMs: number) => format.dateTime(new Date(atMs), { month: 'short', day: 'numeric' });
  const when = (entry: LedgerEntry) =>
    entry.kind === 'kept'
      ? t('recentKept', { date: date(entry.atMs), sessions: entry.sessions ?? 0 })
      : t(entry.kind === 'notNow' ? 'recentNotNow' : 'recentNever', { date: date(entry.atMs) });
  return (
    <section aria-labelledby="for-you-recent" data-testid="for-you-recent" className="min-w-0">
      <CalmHeading id="for-you-recent" count={entries.length}>{t('recent')}</CalmHeading>
      <ul>
        {entries.map((entry) => (
          <li key={entry.key} data-testid="for-you-recent-row" data-entry={entry.kind} className={cn(CALM_ROW, 'grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3')}>
            <AtlasIcon name="harness" className={cn('mt-px size-5', TERTIARY)} />
            <span className="flex min-w-0 flex-col">
              <span className={cn('break-keep text-body-lg leading-body-lg font-[var(--font-weight-signature)]', SECONDARY)}>{kindTitle(tImprove, entry.proposal)}</span>
              <span className={cn('mt-1 text-label leading-label tabular-nums', TERTIARY)}>{when(entry)}</span>
            </span>
            <Outcome entry={entry} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The verdict's ink: a change that helped reads as good news; put-off rows recede. */
const VERDICT_INK = {
  good: 'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-success)]',
  plain: cn('font-[var(--font-weight-signature)]', SECONDARY),
  receded: cn('font-[var(--font-weight-signature)]', TERTIARY),
} as const;

/**
 * What came of a decision: a verdict word, then one sentence under it. A judged change says its
 * figure before and after; a watched one how many sessions are left; a put-off one when it returns.
 */
function Outcome({ entry }: { entry: LedgerEntry }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const said = ((): { word: string; ink: keyof typeof VERDICT_INK; line: string | null } | null => {
    if (entry.kind === 'notNow') return { word: t('verdict.notNow'), ink: 'receded', line: t('verdict.notNowLine') };
    if (entry.kind === 'never') return { word: t('verdict.never'), ink: 'receded', line: null };
    if (entry.verdict) {
      const line = entry.before !== null && entry.after !== null ? changeLineOf(t, entry.proposal, entry.before, entry.after, locale) : null;
      return { word: t(`verdict.${entry.verdict}`), ink: entry.verdict === 'helped' ? 'good' : 'plain', line };
    }
    if (entry.watching === null) return null;
    return { word: t('verdict.watching'), ink: 'plain', line: t('verdict.watchingLine', { rest: Math.max(0, WATCH_SESSIONS - entry.watching) }) };
  })();
  if (!said) return <span />;
  return (
    <span data-testid="for-you-recent-outcome" data-verdict-ink={said.ink} className="flex flex-col items-end text-right">
      <b className={cn('text-body-lg leading-body-lg', VERDICT_INK[said.ink])}>{said.word}</b>
      {said.line ? <span className={cn('mt-1 text-label leading-label tabular-nums', TERTIARY)}>{said.line}</span> : null}
    </span>
  );
}
