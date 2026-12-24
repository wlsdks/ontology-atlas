import type { FinishedCheckRead, RoundsLedger } from '@/shared/contract/vault';
import type { SidecarFile } from '@/shared/lib/vault-folder/sidecar-file';
import { type FinishedMapCheckFile, type RoundLedger, type RoundPassEntry, createRoundLedger, finishedMapCheckText, mapCheckReadingOf } from '@/entities/library-round';

import { recordAnswer } from '../../scripts/design/look/source-text-program.mjs';

const beingAnswered = new Set<Promise<unknown>>();

async function askRust(command: 'vault_rounds_ledger' | 'vault_finished_check', text: string | null): Promise<unknown> {
  const answer = recordAnswer(command, text);
  beingAnswered.add(answer);
  try {
    return await answer;
  } finally {
    beingAnswered.delete(answer);
  }
}

/** Runs `turn`, which moves a fake clock, until no file is left being read: the Rust program answers in real time. */
export async function turnsUntilRead(turn: () => Promise<unknown>): Promise<void> {
  await turn();
  while (beingAnswered.size > 0) {
    await Promise.allSettled(beingAnswered);
    await turn();
  }
}

/** The run history of a ledger of this text, as the app's `vault_rounds_ledger` answers it. */
export const ledgerThroughRust = (text: string | null) => askRust('vault_rounds_ledger', text) as Promise<RoundsLedger>;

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
export const checkThroughRust = async (text: string | null) => mapCheckReadingOf((await askRust('vault_finished_check', text)) as FinishedCheckRead);

/** The page's last finished check over a file in memory. */
export function memoryFinishedCheck(file: SidecarFile): FinishedMapCheckFile {
  return { read: async () => checkThroughRust(await file.read()), replace: (check) => file.write(finishedMapCheckText(check)) };
}
