import type { MapCheckCounts, MapCheckEnd as ToldEnd, MapCheckRun as ToldRun } from '@/shared/contract/vault';
import { cutText } from '@/shared/lib/cut-text';
import type { MapCheckRule } from '@/shared/lib/automations/tauri-map-check';

/** The words a line in `rounds-ledger.jsonl` ends with, by the words Rust tells them in. */
const END_TOLD_AS = {
  checked: 'checked',
  'nothing-compared': 'nothingCompared',
  'no-git': 'noGit',
  stopped: 'stopped',
  'over-time': 'overTime',
  'failed-folder': 'failedFolder',
  'failed-git': 'failedGit',
  'failed-record': 'failedRecord',
} as const satisfies Record<ToldEnd, string>;

/** Only `checked` counts: any other end left the last finished check as it was. */
export type MapCheckEnd = (typeof END_TOLD_AS)[ToldEnd];
export type { MapCheckCounts };

/** What a check that was not recorded has in `detail` when a newer Atlas's result file refused it. */
export const WRITTEN_BY_NEWER_ATLAS = 'written-by-newer-atlas';

export type MapCheckRun = Omit<ToldRun, 'end'> & { end: MapCheckEnd };

export const mapCheckRunOf = (told: ToldRun): MapCheckRun => ({ ...told, end: END_TOLD_AS[told.end] });

/** Concept, rule and path: what makes a finding the same one in two checks. */
export type MapCheckIdentity = [conceptId: string, rule: MapCheckRule, path: string];

/** What is written: the run and a few of its new findings, which are not read back into memory. */
export type MapCheckLedgerLine = MapCheckRun & { newest: MapCheckIdentity[] };

const MAX_NAMED_FINDINGS = 50;
/** Under the 8 KB a line may take, its line break included. */
const MAX_LINE_BYTES = 8_000;
/** Characters of the texts a folder or Git supplies. JSON writes one in six bytes at worst. */
const MAX_TEXT = { name: 120, branch: 200, detail: 300 } as const;

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const cut = (text: string | null, length: number) => (text === null ? null : cutText(text, length));

/** Names the first new findings that fit the line. O(findings named). */
export function mapCheckLedgerLine(run: MapCheckRun, newFindings: readonly MapCheckIdentity[]): MapCheckLedgerLine {
  const line: MapCheckLedgerLine = {
    ...run,
    roundName: cutText(run.roundName, MAX_TEXT.name),
    branch: cut(run.branch, MAX_TEXT.branch),
    otherBranch: cut(run.otherBranch, MAX_TEXT.branch),
    detail: cut(run.detail, MAX_TEXT.detail),
    newest: [],
  };
  let bytes = bytesOf(line);
  for (const identity of newFindings.slice(0, MAX_NAMED_FINDINGS)) {
    bytes += bytesOf(identity) + 1;
    if (bytes > MAX_LINE_BYTES) break;
    line.newest.push(identity);
  }
  return line;
}
