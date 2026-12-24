import { describe, expect, it } from 'vitest';

import { type RoundRecord, createMemoryRoundStore, createRoundStore, parseRoundState } from '@/entities/library-round';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { memoryRoundLedger, writtenPasses } from '@/tests/helpers/round-files';

import { claimRun, recordCutShort } from './run-claim';

const NOW = new Date('2026-09-28T09:10:00.000Z');
const review: RoundRecord = {
  id: 'review',
  name: 'Tidy the map',
  kind: 'ontology',
  cadence: { every: 'hour' },
  enabled: true,
  createdAt: '2026-09-25T00:00:00.000Z',
  nextDueAt: '2026-09-28T03:00:00.000Z',
};
const holding = (round: RoundRecord) => createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [round] }));
const onDisk = (store: { text(): string | null }) => parseRoundState(store.text()).state.rounds[0]!;

/** Two programs claim one run over one file, which refuses a write made over another text. `order` says who takes the next step. */
async function raceToClaim(order: readonly number[]) {
  let text = JSON.stringify({ v: 1, rounds: [review] });
  const waiting: (() => void)[][] = [[], []];
  const claims = waiting.map((steps, program) => {
    const step = () => new Promise<void>((go) => steps.push(go));
    let read = '';
    const store = createRoundStore({
      read: async () => {
        await step();
        read = text;
        return read;
      },
      write: async (next) => {
        await step();
        if (text !== read) throw new ChangedOnDiskError('rounds.json', 0, 0, 'changed');
        text = next;
      },
    });
    return claimRun(store, review, `run-${program}`, NOW);
  });
  const stepsOfBoth = Array.from({ length: 8 }, (_, step) => step % 2);
  for (const program of [...order, ...stepsOfBoth]) {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
    waiting[program]!.shift()?.();
  }
  return Promise.all(claims);
}

describe('claimRun', () => {
  it('writes the run and the next due time together', async () => {
    const store = holding(review);
    expect(await claimRun(store, review, 'run-1', NOW)).toBe('mine');
    expect(onDisk(store).started).toEqual({ id: 'run-1', at: NOW.toISOString() });
    expect(Date.parse(onDisk(store).nextDueAt)).toBeGreaterThan(NOW.getTime());
  });

  it('gives the run to one of two programs, whichever order their reads and writes fall in', async () => {
    const outcomes = new Set<string>();
    for (let order = 0; order < 256; order += 1) {
      const claims = await raceToClaim(Array.from({ length: 8 }, (_, step) => (order >> step) & 1));
      outcomes.add(claims.toSorted().join(' and '));
    }
    expect([...outcomes]).toEqual(['mine and taken']);
  });

  it('is taken when another copy has already finished the run', async () => {
    const store = holding({ ...review, nextDueAt: '2026-09-28T10:00:00.000Z' });
    const before = onDisk(store);
    expect(await claimRun(store, review, 'run-1', NOW)).toBe('taken');
    expect(onDisk(store)).toEqual(before);
  });

  it('is a person\'s to take before the schedule is due', async () => {
    const early = { ...review, nextDueAt: '2026-09-28T10:00:00.000Z' };
    expect(await claimRun(holding(early), early, 'run-1', NOW)).toBe('mine');
  });

  it('is unsaved when the file refuses the write', async () => {
    const store = createRoundStore({
      read: async () => JSON.stringify({ v: 1, rounds: [review] }),
      write: async () => {
        throw new Error('read-only volume');
      },
    });
    expect(await claimRun(store, review, 'run-1', NOW)).toBe('unsaved');
  });
});

describe('recordCutShort', () => {
  const cut = { ...review, started: { id: 'run-1', at: '2026-09-28T03:00:02.000Z' } };

  it('tells a run left unfinished once, and takes its mark off', async () => {
    const store = holding(cut);
    const ledger = memoryRoundLedger();
    expect(await recordCutShort(store, ledger, new Set())).toBe(1);
    expect(await recordCutShort(store, ledger, new Set())).toBe(0);
    expect((await ledger.read()).passes).toMatchObject([{ id: 'run-1', roundId: 'review', startedAt: cut.started.at, outcome: 'failed', note: 'cut-short' }]);
    expect(onDisk(store)).toEqual(review);
  });

  it('adds no second line for a run the history already tells', async () => {
    const ledger = memoryRoundLedger();
    await recordCutShort(holding(cut), ledger, new Set());
    const store = holding(cut);
    expect(await recordCutShort(store, ledger, new Set())).toBe(1);
    expect(writtenPasses(ledger.text())).toHaveLength(1);
    expect(onDisk(store)).toEqual(review);
  });

  it('leaves a run this page is still ending to its own end', async () => {
    const store = holding(cut);
    const ledger = memoryRoundLedger();
    expect(await recordCutShort(store, ledger, new Set(['run-1']))).toBe(0);
    expect(ledger.text()).toBeNull();
    expect(onDisk(store)).toEqual(cut);
  });
});
