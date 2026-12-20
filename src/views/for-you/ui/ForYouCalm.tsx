import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveVerdict } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { RangeMark, rangeScaleMax, StateDot } from '@/shared/ui/measure';

import type { ForYouLedger } from '../model/use-for-you-sources';
import { formatFigure, kindTitle, WATCH_SESSIONS } from './harness-text';

/** Decisions the ledger lists, the newest first. */
const LEDGER_SHOWN = 5;

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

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
  | { kind: 'kept'; key: string; atMs: number; proposal: HarnessImproveKind; before: number | null; after: number | null; low: number | null; high: number | null; watching: number | null; verdict: HarnessImproveVerdict | null; sessions: number | null }
  | { kind: 'notNow'; key: string; atMs: number; proposal: HarnessImproveKind };

/** Nothing waits: what is still running, what was read, and what was decided before. */
export function ForYouCalm({ nowMs, working, documents, ledger, notRead }: CalmProps) {
  const t = useTranslations('forYou');
  const format = useFormatter();
  const checked = ledger?.checkedAtMs ?? null;
  const facts = [
    working !== null ? (
      <Fact key="working" testId="for-you-calm-working" value={String(working.length)} label={t('calmFacts.working')}>
        {working.length ? (
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {working.map((name) => (
              <li key={name}>
                <StateDot tone="live" className="font-mono text-label leading-label text-[color:var(--color-text-secondary)]">
                  {name}
                </StateDot>
              </li>
            ))}
          </ul>
        ) : null}
      </Fact>
    ) : null,
    documents !== null ? (
      <Fact key="questions" testId="for-you-calm-questions" value={t('calmFacts.questions', { open: 0 })} label={t('calmFacts.documents', { read: documents })} />
    ) : null,
    checked !== null ? (
      <Fact key="checked" testId="for-you-calm-checked" value={checkedText(checked, nowMs, format, t)} label={t('calmFacts.checked')} />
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
          <div className="flex flex-col gap-6">{facts}</div>
          {entries.length ? <Ledger entries={entries} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function Fact({ value, label, testId, children }: { value: string; label: string; testId: string; children?: ReactNode }) {
  return (
    <div data-testid={testId} className="flex flex-col">
      <b className="text-display leading-display font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{value}</b>
      <span className={cn('text-body leading-body', TERTIARY)}>{label}</span>
      {children}
    </div>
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
    low: row.verdict?.low ?? null,
    high: row.verdict?.high ?? null,
    watching: row.watching,
    verdict: row.verdict?.kind ?? null,
    sessions: row.verdict ? row.verdict.sessions : row.watching,
  }));
  const set = ledger.dismissed.map((row): LedgerEntry => ({ kind: 'notNow', key: `notNow:${row.kind}`, atMs: row.atMs, proposal: row.kind }));
  return [...kept, ...set].sort((a, b) => b.atMs - a.atMs).slice(0, LEDGER_SHOWN);
}

function Ledger({ entries }: { entries: readonly LedgerEntry[] }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const format = useFormatter();
  const locale = useLocale();
  const date = (atMs: number) => format.dateTime(new Date(atMs), { month: 'short', day: 'numeric' });
  return (
    <section aria-labelledby="for-you-recent" data-testid="for-you-recent" className="flex min-w-0 flex-col">
      <h3 id="for-you-recent" className={cn('flex items-baseline gap-2 pb-1.5 text-label leading-label font-[var(--font-weight-signature)]', TERTIARY)}>
        {t('recent')}
        <span className="font-normal tabular-nums">{entries.length}</span>
      </h3>
      <ul className="flex flex-col">
        {entries.map((entry) => (
          <li key={entry.key} data-testid="for-you-recent-row" data-entry={entry.kind} className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(7.5rem,10rem)_6.5rem] items-start gap-3 py-2">
            <AtlasIcon name="harness" className={cn('mt-px size-5', TERTIARY)} />
            <span className="flex min-w-0 flex-col">
              <span className="break-keep text-body-lg leading-body-lg font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">{kindTitle(tImprove, entry.proposal)}</span>
              <span className={cn('mt-1 text-label leading-label tabular-nums', TERTIARY)}>
                {entry.kind === 'kept' ? t('recentKept', { date: date(entry.atMs), sessions: entry.sessions ?? 0 }) : t('recentNotNow', { date: date(entry.atMs) })}
              </span>
            </span>
            {entry.kind === 'kept' && entry.verdict ? (
              <RangeMark
                low={entry.low}
                high={entry.high}
                before={entry.before}
                after={entry.after}
                max={rangeScaleMax([entry.low, entry.high, entry.before, entry.after])}
                verdict={entry.verdict}
                className="mt-1.5"
              />
            ) : (
              <span />
            )}
            {entry.kind === 'kept' ? <KeptOutcome entry={entry} locale={locale} /> : <span />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Before → after with the verdict once judged; while watched, only how many sessions are left. */
function KeptOutcome({ entry, locale }: { entry: Extract<LedgerEntry, { kind: 'kept' }>; locale: string }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const value = 'block text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]';
  if (entry.verdict) {
    const figures = entry.before !== null && entry.after !== null ? `${formatFigure(entry.proposal, entry.before, locale)} → ${formatFigure(entry.proposal, entry.after, locale)}` : null;
    return (
      <span data-testid="for-you-recent-outcome" className="text-right">
        {figures ? <b className={value}>{figures}</b> : null}
        <span className={cn('block text-label leading-label', TERTIARY)}>{tImprove(`verdict.${entry.verdict}`)}</span>
      </span>
    );
  }
  if (entry.watching === null) return <span />;
  return (
    <span data-testid="for-you-recent-outcome" className="text-right">
      <b className={value}>{t('recentWatching', { rest: Math.max(0, WATCH_SESSIONS - entry.watching) })}</b>
    </span>
  );
}
