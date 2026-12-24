import type { FinishedCheckRead, RoundsLedger } from '@/shared/contract/vault';
import type { SidecarFile } from '@/shared/lib/vault-folder/sidecar-file';
import { type FinishedMapCheckFile, type RoundLedger, type RoundPassEntry, createRoundLedger, finishedMapCheckText, mapCheckReadingOf } from '@/entities/library-round';

import { recordAnswer } from '../../scripts/design/look/source-text-program.mjs';

/** The run history of a ledger of this text, as the app's `vault_rounds_ledger` answers it. */
export const ledgerThroughRust = (text: string | null) => recordAnswer('vault_rounds_ledger', text) as Promise<RoundsLedger>;

export type MemoryRoundLedger = RoundLedger & { text(): string | null };

/** The page's ledger over a file in memory, read by the app's Rust code. */
export function memoryRoundLedger(seed: string | null = null): MemoryRoundLedger {
  let text = seed;
  const file: SidecarFile = {
    read: async () => text,
    write: async (next) => {
      text = next;
    },
  };
  return { ...createRoundLedger(file, () => ledgerThroughRust(text)), text: () => text };
}

/** The passes of a ledger as their lines hold them, map checks left out. */
export function writtenPasses(text: string | null): RoundPassEntry[] {
  const lines = (text ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { kind?: string });
  return lines.filter((line) => line.kind !== 'mapCheck') as RoundPassEntry[];
}

/** What the next check reads of a result file of this text, through the app's Rust code. */
export const checkThroughRust = async (text: string | null) => mapCheckReadingOf((await recordAnswer('vault_finished_check', text)) as FinishedCheckRead);

/** The page's last finished check over a file in memory. */
export function memoryFinishedCheck(file: SidecarFile): FinishedMapCheckFile {
  return { read: async () => checkThroughRust(await file.read()), replace: (check) => file.write(finishedMapCheckText(check)) };
}
