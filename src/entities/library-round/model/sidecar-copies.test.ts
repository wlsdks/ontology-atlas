import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AppDisk, openAppDisk } from '../../../../tests/helpers/app-disk';

import { type FinishedMapCheck, openFinishedMapCheckFile } from './map-check-result';
import type { MapCheckLedgerLine } from './map-check-run';
import { createVaultRoundLedger } from './round-ledger';
import type { RoundRecord } from './round-record';
import { createVaultFileRoundStore } from './round-store';

const LEDGER = '.ontology-atlas/rounds-ledger.jsonl';
const ROUNDS = '.ontology-atlas/rounds.json';
const RESULT = '.ontology-atlas/map-check-result.json';

let disk: AppDisk;

beforeEach(() => {
  disk = openAppDisk({ '.ontology-atlas/.gitignore': '*' });
});
afterEach(() => vi.unstubAllGlobals());

/** What another copy of the app does right before each of this one's next `times` saves of `path` lands. */
function beforeSaves(path: string, times: number, change: (save: number) => void) {
  let saves = 0;
  disk.before((call) => {
    if (call.command !== 'write_vault_text_file' || call.path !== path || saves === times) return;
    saves += 1;
    change(saves);
  });
  return () => saves;
}

const line = (id: string): MapCheckLedgerLine => ({
  v: 1, id, roundId: 'nightly', roundName: 'Check the map', kind: 'mapCheck', trigger: 'clock', startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z',
  outcome: 'notChecked', end: 'stopped', counts: null, branch: null, otherBranch: null, detail: null, wallMs: 1, cpuMs: 1, newest: [],
});
const ids = () => (disk.text(LEDGER) ?? '').split('\n').filter(Boolean).map((text) => (JSON.parse(text) as { id: string }).id);
const otherAppends = (id: string) => disk.write(LEDGER, `${disk.text(LEDGER) ?? ''}${JSON.stringify(line(id))}\n`);
const round = (id: string): RoundRecord => ({
  id, name: id, kind: 'ontology', cadence: { every: '6h' }, enabled: true, query: '', createdAt: '2026-12-16T00:00:00.000Z', nextDueAt: '2099-01-01T00:00:00.000Z',
});

describe('a file two copies of the app write', () => {
  it('keeps the line another copy wrote between the read and the save, in a ledger that exists and in a new one', async () => {
    const ledger = createVaultRoundLedger(disk.folder);
    beforeSaves(LEDGER, 1, () => otherAppends('first of the other'));
    await ledger.append(line('first'));
    expect(ids()).toEqual(['first of the other', 'first']);
    beforeSaves(LEDGER, 1, () => otherAppends('second of the other'));
    await ledger.append(line('second'));
    expect(ids()).toEqual(['first of the other', 'first', 'second of the other', 'second']);
  });

  it('tries once more and then says the line was not written, leaving the file as the other copy left it', async () => {
    const ledger = createVaultRoundLedger(disk.folder);
    await ledger.append(line('own'));
    const saves = beforeSaves(LEDGER, 9, (save) => otherAppends(`other ${save}`));
    await expect(ledger.append(line('lost'))).rejects.toThrow('changed on disk');
    expect(saves()).toBe(2);
    expect(ids()).toEqual(['own', 'other 1', 'other 2']);
  });

  it('makes a schedule change again over what another copy saved', async () => {
    const store = createVaultFileRoundStore(disk.folder);
    await store.upsert(round('a'));
    beforeSaves(ROUNDS, 1, () => disk.write(ROUNDS, JSON.stringify({ v: 1, rounds: [round('a'), round('of the other copy')] })));
    expect((await store.patch('a', { enabled: false })).status).toBe('saved');
    expect((JSON.parse(disk.text(ROUNDS)!) as { rounds: RoundRecord[] }).rounds.map(({ id, enabled }) => [id, enabled])).toEqual([['a', false], ['of the other copy', true]]);
  });

  it('replaces the last finished check whole, so the copy that finished later wins', async () => {
    const file = openFinishedMapCheckFile(disk.folder);
    const check: FinishedMapCheck = {
      v: 1, id: 'own', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null, concepts: 1, compared: 1, notDated: 0, leftOut: [], partlyListed: false, hasCode: true,
      totalFindings: 0, tooMany: false, isFirst: false, newKnown: true, findings: [],
    };
    await file.replace(check);
    await file.read();
    beforeSaves(RESULT, 1, () => disk.write(RESULT, JSON.stringify({ ...check, id: 'other' })));
    await file.replace(check);
    expect(JSON.parse(disk.text(RESULT)!)).toMatchObject({ id: 'own' });
  });
});
