import { beforeEach, describe, expect, it } from 'vitest';

import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';

import { type FinishedMapCheck, openFinishedMapCheckFile } from './map-check-result';
import type { MapCheckLedgerLine } from './map-check-run';
import { createVaultRoundLedger } from './round-ledger';
import type { RoundRecord } from './round-record';
import { createVaultFileRoundStore } from './round-store';

const LEDGER = 'rounds-ledger.jsonl';
const ROUNDS = 'rounds.json';
const RESULT = 'map-check-result.json';

/** The sidecar's files, and what another copy of the app does right before this one's save lands. */
let disk: Map<string, string>;
let beforeSave: (name: string) => void;
let beforeOpening: (name: string) => void;

/** A handle as the app's own is: a save is refused when the file is no longer what this handle last read or wrote. */
function appFile(name: string, made: boolean) {
  let known: string | null = made ? '' : null;
  return {
    getFile: async () => {
      known = disk.get(name)!;
      const text = known;
      return { text: async () => text };
    },
    createWritable: async () => {
      let content = '';
      return {
        write: async (text: string) => { content += text; },
        close: async () => {
          beforeSave(name);
          if (known !== null && disk.get(name) !== known) throw new ChangedOnDiskError(name, Number.NaN, 2, `${name} (changed on disk)`);
          disk.set(name, content);
          known = content;
        },
      };
    },
  };
}

function appFolder(): FileSystemDirectoryHandle {
  const sidecar = {
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      const missing = !disk.has(name);
      beforeOpening(name);
      if (missing && !options?.create) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      const made = !disk.has(name);
      if (made) disk.set(name, '');
      return appFile(name, made);
    },
  };
  return { getDirectoryHandle: async () => sidecar } as unknown as FileSystemDirectoryHandle;
}

beforeEach(() => {
  disk = new Map([['.gitignore', '*']]);
  beforeSave = () => {};
  beforeOpening = () => {};
});

const line = (id: string): MapCheckLedgerLine => ({
  v: 1, id, roundId: 'nightly', roundName: 'Check the map', kind: 'mapCheck', trigger: 'clock', startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z',
  outcome: 'notChecked', end: 'stopped', counts: null, branch: null, otherBranch: null, detail: null, wallMs: 1, cpuMs: 1, newest: [],
});
const ids = () => (disk.get(LEDGER) ?? '').split('\n').filter(Boolean).map((text) => (JSON.parse(text) as { id: string }).id);
/** What another copy appends once, right before this copy's save. */
function otherCopyAppends(id: string) {
  beforeSave = (name) => {
    beforeSave = () => {};
    disk.set(name, `${disk.get(name) ?? ''}${JSON.stringify(line(id))}\n`);
  };
}
const round = (id: string): RoundRecord => ({
  id, name: id, kind: 'ontology', cadence: { every: '6h' }, enabled: true, query: '', createdAt: '2026-12-16T00:00:00.000Z', nextDueAt: '2099-01-01T00:00:00.000Z',
});

describe('a file two copies of the app write', () => {
  it('keeps the line another copy wrote between the read and the save, in a ledger that exists and in a new one', async () => {
    const ledger = createVaultRoundLedger(appFolder());
    otherCopyAppends('first of the other');
    await ledger.append(line('first'));
    expect(ids()).toEqual(['first of the other', 'first']);
    otherCopyAppends('second of the other');
    await ledger.append(line('second'));
    expect(ids()).toEqual(['first of the other', 'first', 'second of the other', 'second']);
  });

  it('keeps a first line another copy wrote before this one made the file', async () => {
    const ledger = createVaultRoundLedger(appFolder());
    beforeOpening = (name) => {
      if (name !== LEDGER) return;
      beforeOpening = () => {};
      disk.set(name, `${JSON.stringify(line('other'))}\n`);
    };
    await ledger.append(line('own'));
    expect(ids()).toEqual(['other', 'own']);
  });

  it('tries once more and then says the line was not written, leaving the file as the other copy left it', async () => {
    const ledger = createVaultRoundLedger(appFolder());
    await ledger.append(line('own'));
    let saves = 0;
    beforeSave = (name) => {
      saves += 1;
      disk.set(name, `${disk.get(name)!}${JSON.stringify(line(`other ${saves}`))}\n`);
    };
    await expect(ledger.append(line('lost'))).rejects.toThrow('changed on disk');
    expect(saves).toBe(2);
    expect(ids()).toEqual(['own', 'other 1', 'other 2']);
  });

  it('makes a schedule change again over what another copy saved', async () => {
    const store = createVaultFileRoundStore(appFolder());
    await store.upsert(round('a'));
    beforeSave = (name) => {
      beforeSave = () => {};
      disk.set(name, JSON.stringify({ v: 1, rounds: [round('a'), round('of the other copy')] }));
    };
    expect((await store.patch('a', { enabled: false })).status).toBe('saved');
    expect((JSON.parse(disk.get(ROUNDS)!) as { rounds: RoundRecord[] }).rounds.map(({ id, enabled }) => [id, enabled])).toEqual([['a', false], ['of the other copy', true]]);
  });

  it('replaces the last finished check whole, so the copy that finished later wins', async () => {
    const file = openFinishedMapCheckFile(appFolder());
    const check: FinishedMapCheck = {
      v: 1, id: 'own', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null, concepts: 1, compared: 1, notDated: 0, leftOut: [], partlyListed: false, hasCode: true,
      totalFindings: 0, tooMany: false, newKnown: true, findings: [],
    };
    await file.replace(check);
    await file.read();
    beforeSave = (name) => disk.set(name, JSON.stringify({ ...check, id: 'other' }));
    await file.replace(check);
    expect(JSON.parse(disk.get(RESULT)!)).toMatchObject({ id: 'own' });
  });
});
