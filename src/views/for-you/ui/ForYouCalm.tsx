import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveVerdict } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { StateDot } from '@/shared/ui/measure';

import type { ForYouLedger } from '../model/use-for-you-sources';
import { changeLineOf, kindTitle, WATCH_SESSIONS } from './harness-text';

/** Decisions the ledger lists, the newest first. */
const LEDGER_SHOWN = 5;

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
/** A figure inside a calm sentence: the sentence's size, the figure's weight and ink. */
const FIGURE = (chunks: ReactNode) => <b className="font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{chunks}</b>;

export interface CalmProps {
  nowMs: number;
  /** Worktree names of the sessions working now; `null` when the list is not read. */
  working: readonly string[] | null;
  /** The folder's concept count when the documents were read; `null` otherwise. */
  documents: number | null;
  ledger: ForYouLedger | null;
  /** The lines naming sources that could not be read, drawn instead of the calm sentence. */
  notRead: ReactNode;
}

type LedgerEntry =
  | { kind: 'kept'; key: string; atMs: number; proposal: HarnessImproveKind; before: number | null; after: number | null; watching: number | null; verdict: HarnessImproveVerdict | null; sessions: number | null }
  | { kind: 'notNow'; key: string; atMs: number; proposal: HarnessImproveKind }
  | { kind: 'never'; key: string; atMs: number; proposal: HarnessImproveKind };

/** Nothing waits: what is still running, what was read, and what was decided before, each in a sentence. */
export function ForYouCalm({ nowMs, working, documents, ledger, notRead }: CalmProps) {
  const t = useTranslations('forYou');
  const format = useFormatter();
  const checked = ledger?.checkedAtMs ?? null;
  const facts = [
    working !== null ? (
      <div key="working" data-testid="for-you-calm-working">
        <Sentence>{t.rich('calmFacts.working', { running: working.length, b: FIGURE })}</Sentence>
        {working.length ? (
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {working.map((name) => (
              <li key={name}>
                <StateDot tone="live" className={cn('font-mono text-label leading-label', SECONDARY)}>
                  {name}
                </StateDot>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    ) : null,
    documents !== null ? (
      <Sentence key="questions" testId="for-you-calm-questions">
        {t.rich('calmFacts.questions', { read: documents, open: 0, b: FIGURE })}
      </Sentence>
    ) : null,
    checked !== null ? (
      <Sentence key="checked" testId="for-you-calm-checked">
        {t.rich('calmFacts.checked', { when: checkedText(checked, nowMs, format, t), b: FIGURE })}
      </Sentence>
    ) : null,
  ].filter(Boolean);
  const entries = ledgerEntries(ledger);
  return (
    <div data-testid="for-you-calm-page" className="mx-auto w-full max-w-[70rem] pt-[9vh]">
      {notRead ?? (
        <>
          <h2 data-testid="for-you-calm" className="text-hero-lg leading-hero-lg font-[var(--font-weight-emphasis)] tracking-[var(--tracking-display)] break-keep text-[color:var(--color-text-primary)]">
            {t('calm')}
          </h2>
          <p className={cn('mt-2 break-keep text-body-lg leading-body-lg', TERTIARY)}>{t('calmBody')}</p>
        </>
      )}
      {facts.length || entries.length ? (
        <div className="mt-14 grid gap-14 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="flex flex-col gap-5">{facts}</div>
          {entries.length ? <Ledger entries={entries} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function Sentence({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <p data-testid={testId} className={cn('break-keep text-body-lg leading-body-lg', SECONDARY)}>
      {children}
    </p>
  );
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
    <section aria-labelledby="for-you-recent" data-testid="for-you-recent" className="flex min-w-0 flex-col">
      <h3 id="for-you-recent" className={cn('flex items-baseline gap-2 pb-1.5 text-label leading-label font-[var(--font-weight-signature)]', TERTIARY)}>
        {t('recent')}
        <span className="font-normal tabular-nums">{entries.length}</span>
      </h3>
      <ul className="flex flex-col">
        {entries.map((entry) => (
          <li key={entry.key} data-testid="for-you-recent-row" data-entry={entry.kind} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-3 py-2">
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
