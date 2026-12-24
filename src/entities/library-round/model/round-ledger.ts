import type {
  ChangedSource,
  PageUndone,
  PassOutcome,
  RoundPass,
  RoundsLedger,
  RecheckConcept as ToldConcept,
  RecheckRecord as ToldRecord,
} from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { retryOnceIfChanged } from '@/shared/lib/vault-folder/checked-save';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { type SidecarFile, openSharedSidecarFile } from '@/shared/lib/vault-folder/sidecar-file';

import { type MapCheckLedgerLine, type MapCheckRun, mapCheckRunOf } from './map-check-run';

/**
 * `.ontology-atlas/rounds-ledger.jsonl`: one line per pass or gap, with no page text or tool
 * output. Rust reads it (`src-tauri/crates/vault-records/src/ledger.rs`); the page adds lines. `asleep` is an entry so a sleeping Mac is told apart from a paused round.
 */

const ROUNDS_LEDGER_FILE = 'rounds-ledger.jsonl';
export const ROUNDS_LEDGER_CAP = 500;

/** What Rust tells, which names what it does not know `null`, or what a run on the page says, which leaves it out. */
type MayLeaveOut<Told> = Told extends readonly (infer Item)[]
  ? MayLeaveOut<Item>[]
  : Told extends object
    ? { [Key in keyof Told as null extends Told[Key] ? never : Key]: MayLeaveOut<Told[Key]> } & {
        [Key in keyof Told as null extends Told[Key] ? Key : never]?: MayLeaveOut<Told[Key]>;
      }
    : Told;

/** One pass of a schedule, or a gap. */
export type RoundPassEntry = MayLeaveOut<RoundPass>;
export type RoundPassOutcome = PassOutcome;
export type RoundUndone = MayLeaveOut<PageUndone>;
export type RecheckConcept = MayLeaveOut<ToldConcept>;
export type RecheckRecord = MayLeaveOut<ToldRecord>;
export type { ChangedSource };

const SAVED_ANSWERS = 'wiki/answers';

/**
 * Whether a source check that found nothing had nothing to judge. Runs recorded before the check left
 * saved answers out counted them, so a run of that folder alone judged nothing whatever it counted.
 */
export function checkedNothing({ kind, outcome, checked, places }: RoundPassEntry): boolean {
  if (kind !== 'consistency' || outcome !== 'held') return false;
  return checked === 0 || (!!places?.length && places.every((path) => path === SAVED_ANSWERS || path.startsWith(`${SAVED_ANSWERS}/`)));
}

/** Documents of the recheck run `runId` that a later undo line put back. */
export function recheckUndonePaths(entries: readonly RoundPassEntry[], runId: string): Set<string> {
  const paths = new Set<string>();
  for (const entry of entries) {
    if (entry.recheck?.undoOf === runId) for (const path of entry.recheck.undone ?? []) paths.add(path);
  }
  return paths;
}

/** A run as its line holds it, the format first. */
function lineOf(run: RoundPassEntry | MapCheckLedgerLine): object {
  if (!('end' in run)) return { v: 1, ...run };
  const { id, roundId, roundName, trigger, startedAt, endedAt, ...rest } = run;
  return { v: 1, id, roundId, roundName, kind: 'mapCheck', trigger, startedAt, endedAt, outcome: run.end === 'checked' ? 'checked' : 'notChecked', ...rest };
}

/** The lines before it stay as they are, those of a newer Atlas too. */
export function appendToLedgerText(current: string, run: RoundPassEntry | MapCheckLedgerLine, cap = ROUNDS_LEDGER_CAP): string {
  const prior = current.split('\n').filter((line) => line.trim()).slice(-(cap - 1));
  return [...prior, JSON.stringify(lineOf(run))].join('\n') + '\n';
}

/** Oldest first. */
export interface RoundLedgerLines {
  passes: RoundPassEntry[];
  mapChecks: MapCheckRun[];
  /** Lines a newer Atlas wrote, which this one cannot read: runs, sleep gaps and undo lines alike. */
  newer: number;
  damaged: number;
}

export interface RoundLedger {
  /** Rejects when the file was not read: that is not a vault nothing ran in. */
  read(): Promise<RoundLedgerLines>;
  append(run: RoundPassEntry | MapCheckLedgerLine): Promise<void>;
}

/** The ledger `ask` reads and `file` adds lines to. */
export function createRoundLedger(file: SidecarFile, ask: () => Promise<RoundsLedger>): RoundLedger {
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job, job);
    tail = run;
    return run;
  };
  return {
    read: () =>
      enqueue(async () => {
        const ledger = await ask();
        if (ledger.kind === 'absent') return { passes: [], mapChecks: [], newer: 0, damaged: 0 };
        return { passes: ledger.passes, mapChecks: ledger.mapChecks.map(mapCheckRunOf), newer: ledger.newer, damaged: ledger.damaged };
      }),
    append: (run) =>
      enqueue(() =>
        retryOnceIfChanged(async () => {
          const current = (await file.read()) ?? '';
          await file.write(appendToLedgerText(current, run));
        }),
      ),
  };
}

export function createVaultRoundLedger(handle: FileSystemDirectoryHandle): RoundLedger {
  return createRoundLedger(openSharedSidecarFile(handle, ROUNDS_LEDGER_FILE), async () => {
    const vaultPath = getTauriVaultRootPath(handle);
    if (!vaultPath) return { kind: 'absent' };
    const reply = await call('vault_rounds_ledger', { vaultPath });
    if (reply.kind === 'ok') return reply.value;
    throw codedFailure(reply.failure.code);
  });
}
