import { expect, it } from 'vitest';

import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { Facts, PortLine } from '@/widgets/work-monitor';

import { appRowsOf, commonOf, factOf, inPlaces, inTabOrder, memoryWords, neighboursOf, newestOf, portOf, sinceOf, worktreeOf } from './ports';

const line = (port: number, patch: Partial<PortLine> = {}): PortLine => ({ key: `${port}`, ports: [port], session: null, holder: 'outside', isServer: false, isAirplay: false, tool: 'other', name: 'Sample', app: null, script: null, folder: null, startedAtMs: null, memoryBytes: null, server: null, ...patch });

it('takes a whole number of a port and nothing else', () => {
  expect(['3748', '65535', '0', '65536', '37a', ''].map(portOf)).toEqual([3748, 65535, null, null, null, null]);
});

it('names the program that listens before what trying the port told', () => {
  const tried = new Map([[3000, 'taken'], [4000, 'free']] as const);
  const held = line(3000);
  expect([3000, 4000, 5000].map((port) => factOf(port, [held], tried))).toEqual([{ kind: 'held', line: held }, { kind: 'free' }, null]);
  expect(factOf(3000, [], tried)).toEqual({ kind: 'taken' });
});

it('tells the free common ports from those of each holder, and none as free before it was tried', () => {
  const airplay = line(5000, { ports: [5000, 7000], isAirplay: true });
  const tried = new Map([[3000, 'free'], [4000, 'taken'], [8000, 'free']] as const);
  const { free, untried, held } = commonOf((port) => factOf(port, [airplay], tried));
  expect({ free, untried, held: held.map(({ ports }) => ports) }).toEqual({ free: [3000, 8000], untried: [5173, 5432, 8080], held: [[4000], [5000, 7000]] });
});

it('looks for a free port on both sides and past neither end', () => {
  expect(neighboursOf(5000)).toEqual([5001, 4999, 5002, 4998, 5003, 4997, 5004, 4996, 5005]);
  expect(neighboursOf(65_535)).toHaveLength(9);
  expect(neighboursOf(1).every((port) => port > 1)).toBe(true);
});

it('puts macOS in one row without AirPlay, and keeps the places as amounts change', () => {
  const facts = { system: { gb: 3 }, programs: [{ program: { app: null, name: 'Sample' }, uses: { gb: 5 } }] } as unknown as Facts;
  const macos = { holder: 'macos', name: 'rapportd' } as const;
  const rows = appRowsOf([line(7000, { ...macos, isAirplay: true }), line(50281, macos), line(49152, { ...macos, name: 'b' }), line(6768), line(99, { name: 'Unread' })], facts);
  expect(rows.map(({ name, ports, gb }) => [name, ports, gb])).toEqual([['Sample', [6768], 5], [null, [49152, 50281], 3], ['Unread', [99], null]]);
  expect(inPlaces(rows, ['macos', rows[0]!.key]).map(({ name }) => name)).toEqual([null, 'Sample', 'Unread']);
});

it('opens the server started last and lists the longest first', () => {
  const servers = [line(1, { startedAtMs: 20 }), line(2, { startedAtMs: 10 }), line(3)];
  expect(newestOf(servers)?.key).toBe('1');
  expect(inTabOrder(servers).map(({ key }) => key)).toEqual(['2', '1', '3']);
});

it('finds the worktree of a folder only where one has that name', () => {
  const at = (...paths: string[]) => paths.map((path) => ({ id: path, path })) as unknown as WorktreeRow[];
  expect(worktreeOf('main-5/web', at('/a/main-5', '/a/web'))?.id).toBe('/a/main-5');
  expect(worktreeOf('main', at('/a/main', '/b/main'))).toBeNull();
  expect(worktreeOf(null, at('/a/main'))).toBeNull();
});

it('never writes 1000 MB', () => {
  expect([84, 999, 999.6, 1024, 1536].map((mb) => memoryWords(mb * 1024 ** 2))).toEqual(['84 MB', '999 MB', '1.0 GB', '1.0 GB', '1.5 GB']);
});

it('says since when by the clock for two days, then by the date', () => {
  const now = new Date(2026, 11, 29, 9, 59).getTime();
  const since = (day: number) => sinceOf(new Date(2026, 11, day, 14, 9).getTime(), now, 'en');
  expect([since(28), since(27)]).toEqual([{ on: 'yesterday', time: '14:09' }, { on: 'day', date: 'December 27' }]);
});
