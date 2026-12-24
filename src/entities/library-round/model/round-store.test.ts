import { describe, expect, it } from 'vitest';

import { type MapCheckSchedule, type RoundRecord, parseMapCheckState, parseRoundState, serializeRoundState } from './round-record';
import { createMemoryRoundStore, createRoundStore, createVaultFileMapCheckStore, createVaultFileRoundStore } from './round-store';

function round(overrides: Partial<RoundRecord> = {}): RoundRecord {
  return {
    id: 'r1',
    name: 'Pages still match',
    kind: 'consistency',
    cadence: { every: 'hour' },
    enabled: true,
    createdAt: '2026-09-17T00:00:00.000Z',
    nextDueAt: '2026-09-17T01:00:00.000Z',
    ...overrides,
  };
}

const nightly: MapCheckSchedule = {
  ...round({ id: 'nightly', name: 'Check the map every night' }),
  kind: 'mapCheck',
  cadence: { daily: '03:00', weekdaysOnly: false },
};

/** The sidecar folder as a map of file name to text. */
function sidecarFolder(files: Map<string, string>): FileSystemDirectoryHandle {
  const sidecar = {
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      if (!files.has(name) && !options?.create) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      return {
        getFile: async () => new File([files.get(name) ?? ''], 'file'),
        createWritable: async () => ({ write: async (text: string) => void files.set(name, text), close: async () => {} }),
      };
    },
  };
  return { getDirectoryHandle: async () => sidecar } as unknown as FileSystemDirectoryHandle;
}

describe('the map check schedule', () => {
  it('is saved, changed and removed in its own file, leaving rounds.json byte for byte', async () => {
    const before = `${JSON.stringify({ v: 1, rounds: [round()] })}   `;
    const files = new Map([['.gitignore', '*'], ['rounds.json', before]]);
    const store = createVaultFileMapCheckStore(sidecarFolder(files));
    expect((await store.upsert(nightly)).status).toBe('saved');
    expect(parseMapCheckState(files.get('map-check-schedule.json')!).state.rounds).toEqual([nightly]);
    await store.patch('nightly', { enabled: false });
    expect((await store.read()).state.rounds[0]).toEqual({ ...nightly, enabled: false });
    await store.remove('nightly');
    expect(files.get('rounds.json')).toBe(before);
    expect((await createVaultFileRoundStore(sidecarFolder(files)).read()).state.rounds).toEqual([round()]);
  });

  it('reads no other kind, and rounds.json still reads no map check, as an older build does not', () => {
    const text = (item: unknown) => JSON.stringify({ v: 1, rounds: [item] });
    expect(parseMapCheckState(text(round())).status).toBe('malformed');
    expect(parseMapCheckState(text({ ...nightly, id: 'x'.repeat(201) })).status).toBe('malformed');
    expect(parseRoundState(text(nightly)).status).toBe('malformed');
  });

  it('is not written over when it could not be read', async () => {
    const files = new Map([['.gitignore', '*'], ['map-check-schedule.json', '{ not json']]);
    expect((await createVaultFileMapCheckStore(sidecarFolder(files)).upsert(nightly)).status).toBe('blocked_malformed');
    expect(files.get('map-check-schedule.json')).toBe('{ not json');
  });
});

describe('round store', () => {
  it('starts empty, then upserts, patches and removes by id', async () => {
    const store = createMemoryRoundStore();
    expect((await store.read()).status).toBe('missing');

    const saved = await store.upsert(round());
    expect(saved.status).toBe('saved');
    expect(saved.state.rounds).toHaveLength(1);

    const patched = await store.patch('r1', { enabled: false, lastPassAt: '2026-09-17T01:00:00.000Z' });
    expect(patched.state.rounds[0]).toMatchObject({ enabled: false, lastPassAt: '2026-09-17T01:00:00.000Z' });
    const fromStored = await store.patch('r1', (current) => ({ name: `${current.name} (seen ${current.lastPassAt})` }));
    expect(fromStored.state.rounds[0].name).toContain('(seen 2026-09-17T01:00:00.000Z)');

    const replaced = await store.upsert(round({ name: 'renamed' }));
    expect(replaced.state.rounds).toHaveLength(1);
    expect(replaced.state.rounds[0].name).toBe('renamed');

    const removed = await store.remove('r1');
    expect(removed.state.rounds).toEqual([]);
  });

  it('keeps a schedule of a kind it does not know as it was, whatever it saves beside it', async () => {
    const newer = { id: 'n', name: 'Nightly tidy', kind: 'tidy', cadence: { moon: 'full' }, steps: [{ do: 'tidy', depth: null }] };
    const store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [newer, round()] }));
    await store.patch('r1', { enabled: false });
    await store.upsert(round({ id: 'r2' }));
    await store.markAway('2026-09-16T18:30:00.000Z');
    await store.markBack('2026-09-17T09:02:00.000Z');
    await store.remove('r1');
    const saved = JSON.parse(store.text()!).rounds as { id: string }[];
    expect(saved.map((entry) => entry.id).toSorted()).toEqual(['n', 'r2']);
    expect(saved.find((entry) => entry.id === 'n')).toEqual(newer);
  });

  it('refuses to write over a file it could not read', async () => {
    const store = createMemoryRoundStore('{ not json');
    const result = await store.upsert(round());
    expect(result.status).toBe('blocked_malformed');
    expect(store.text()).toBe('{ not json');
  });

  it('reports an unreadable medium and writes nothing', async () => {
    const store = createRoundStore({
      read: async () => {
        throw new Error('disk');
      },
      write: async () => {
        throw new Error('should not write');
      },
    });
    expect((await store.read()).status).toBe('unavailable');
    expect((await store.upsert(round())).status).toBe('blocked_unavailable');
  });

  it('serializes concurrent mutations so neither is lost', async () => {
    const store = createMemoryRoundStore(serializeRoundState({ v: 1, rounds: [] }));
    await Promise.all([store.upsert(round({ id: 'a' })), store.upsert(round({ id: 'b' }))]);
    const state = (await store.read()).state;
    expect(state.rounds.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('writes nothing for an absence in a folder that has no automation', async () => {
    const store = createMemoryRoundStore();
    const away = await store.markAway('2026-09-16T18:30:00.000Z');
    expect(away.state.awayFrom).toBeUndefined();
    await store.markBack('2026-09-17T09:02:00.000Z');
    expect(store.text()).toBeNull();
  });

  it('opens an absence once, and closes it into the last completed span', async () => {
    const store = createMemoryRoundStore();
    await store.upsert(round());
    const away = await store.markAway('2026-09-16T18:30:00.000Z');
    expect(away.state.awayFrom).toBe('2026-09-16T18:30:00.000Z');
    expect(away.state.rounds).toHaveLength(1);
    // A second hide while away keeps the first moment.
    const again = await store.markAway('2026-09-16T19:00:00.000Z');
    expect(again.state.awayFrom).toBe('2026-09-16T18:30:00.000Z');
    const back = await store.markBack('2026-09-17T09:02:00.000Z');
    expect(back.state.awayFrom).toBeUndefined();
    expect(back.state.lastAway).toEqual({ from: '2026-09-16T18:30:00.000Z', to: '2026-09-17T09:02:00.000Z' });
    expect(store.text()).not.toContain('awayFrom');
    // Back without an open absence changes nothing.
    const noop = await store.markBack('2026-09-17T09:03:00.000Z');
    expect(noop.state.lastAway?.to).toBe('2026-09-17T09:02:00.000Z');
  });

  it('does not believe an absence left behind by a crash: the span starts at the last pass', async () => {
    // A stale absence from a crashed process; the later pass proves the app was awake after it.
    const store = createMemoryRoundStore(
      serializeRoundState({
        v: 1,
        rounds: [round({ lastPassAt: '2026-09-17T08:00:00.000Z' })],
        awayFrom: '2026-09-14T22:00:00.000Z',
      }),
    );
    const back = await store.markBack('2026-09-17T09:02:00.000Z');
    expect(back.state.awayFrom).toBeUndefined();
    expect(back.state.lastAway).toEqual({ from: '2026-09-17T08:00:00.000Z', to: '2026-09-17T09:02:00.000Z' });
  });

  it('falls back to this process when nothing else dates the stale absence', async () => {
    const constructedAfter = Date.now();
    const store = createMemoryRoundStore(serializeRoundState({ v: 1, rounds: [round()], awayFrom: '2020-01-01T00:00:00.000Z' }));
    const at = new Date(Date.now() + 1_000).toISOString();
    const back = await store.markBack(at);
    expect(back.state.lastAway?.to).toBe(at);
    expect(Date.parse(back.state.lastAway!.from)).toBeGreaterThanOrEqual(constructedAfter);
  });
});
