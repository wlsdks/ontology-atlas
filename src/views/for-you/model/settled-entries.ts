import type { HarnessImproveKind, HarnessImproveVerdict } from '@/shared/lib/harness-improve/tauri-harness-improve';
import type { SettledAnswer } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';

import type { ForYouLedger } from './use-for-you-sources';

/** The page lists this many decisions, the newest first. */
const ENTRIES_MAX = 8;

/** A decision about a memory proposal: kept, put off, or set aside for good. */
export type LedgerEntry = { key: string; atMs: number; proposal: HarnessImproveKind } & (
  | { kind: 'kept'; before: number | null; after: number | null; watching: number | null; verdict: HarnessImproveVerdict | null }
  | { kind: 'notNow' }
  | { kind: 'never' }
);

export type SettledEntry = LedgerEntry | { kind: 'answer'; key: string; atMs: number; answer: SettledAnswer };

/** An answer's day is a day of the person's own calendar, with no hour: it stands at that day's end, before what a ledger dates by the minute. */
const endOfDay = (date: string) => new Date(`${date}T23:59:59`).getTime();

function ledgerEntries(ledger: ForYouLedger): LedgerEntry[] {
  return [
    ...ledger.kept.map((row): LedgerEntry => ({ kind: 'kept', key: `kept:${row.keepId}`, atMs: row.atMs, proposal: row.kind, before: row.before, after: row.after, watching: row.watching, verdict: row.verdict?.kind ?? null })),
    ...ledger.dismissed.map((row): LedgerEntry => ({ kind: row.mode === 'never' ? 'never' : 'notNow', key: `${row.mode}:${row.kind}`, atMs: row.atMs, proposal: row.kind })),
  ];
}

/** What was settled in the folder, the newest first: the answers its documents hold and the decisions about memory proposals. */
export function settledEntries(settled: readonly SettledAnswer[], ledger: ForYouLedger | null): SettledEntry[] {
  const answers = settled.map((answer): SettledEntry => ({ kind: 'answer', key: `answer:${answer.slug}:${answer.line}`, atMs: endOfDay(answer.date), answer }));
  return [...answers, ...(ledger ? ledgerEntries(ledger) : [])].sort((a, b) => b.atMs - a.atMs).slice(0, ENTRIES_MAX);
}
