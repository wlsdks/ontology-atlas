import { describe, expect, it } from 'vitest';

import type { PortHolder, PortRow } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import { appPortsOf, portLinesOf, portsText, withKeptLines } from './port-lines';

const row = (port: number, holder: PortHolder, patch: Partial<PortRow> = {}): PortRow => ({ ports: [port], holder, isServer: holder.kind !== 'macos' && holder.kind !== 'outside', isAirplay: false, tool: 'node', name: null, app: null, script: null, folder: [], worktreeId: null, startedAt: null, memoryBytes: null, stopPid: null, ...patch });
const held = (port: number, pid: number, patch: Partial<PortRow> = {}) => row(port, { kind: 'session', pid }, { stopPid: 1, startedAt: 41, ...patch });
const outside = (port: number, name: string | null) => row(port, { kind: 'outside' }, { tool: 'other', name, stopPid: 9, startedAt: 41 });
const sessions = [sessionOf(1), sessionOf(2)];

describe('port lines', () => {
  it('of one app are one entry with every port once and the oldest time, apart from a system program of that name', () => {
    const app = (port: number, patch: Partial<PortRow>) => row(port, { kind: 'outside' }, { tool: 'other', name: 'Sample Editor', app: 'org.example.editor', ...patch });
    const apps = appPortsOf(portLinesOf([
      app(6768, { ports: [6768, 57100], folder: ['base'], startedAt: 90 }),
      app(6768, { folder: ['base'], startedAt: null }),
      app(6001, { name: 'Sample Editor Helper', folder: ['docs'], startedAt: 50 }),
      row(7000, { kind: 'macos' }, { name: 'Sample Editor', startedAt: 10 }),
    ], sessions));
    expect(apps.map(({ name, ports, folders, startedAtMs }) => [name, ports, folders, startedAtMs])).toEqual([
      ['Sample Editor', [6001, 6768, 57100], ['docs', 'base'], 50_000],
      ['Sample Editor', [7000], [], 10_000],
    ]);
  });

  it('stand by whose they are, then by lowest port', () => {
    const lines = portLinesOf([
      row(80, { kind: 'macos' }, { name: 'Sample Service' }),
      outside(90, 'Sample App'),
      row(9000, { kind: 'outside' }, { folder: ['base'] }),
      row(8080, { kind: 'agent' }),
      row(3500, { kind: 'outsideAgent' }),
      held(3000, 302),
      held(5173, 301),
      held(4000, 301),
    ], sessions);
    expect(lines.map(line => line.ports[0])).toEqual([4000, 5173, 3000, 3500, 8080, 9000, 90, 80]);
  });

  it('are two for two programs on one port, and for two alike', () => {
    const lines = portLinesOf([outside(5000, 'Sample B'), outside(5000, 'Sample A'), outside(5000, 'Sample A'), held(5000, 301), held(5000, 302)], sessions);
    expect(new Set(lines.map(line => line.key)).size).toBe(5);
    expect(lines.map(line => line.session?.number ?? line.name)).toEqual([1, 2, 'Sample A', 'Sample A', 'Sample B']);
  });

  it('keep their key while a server listens on one more port', () => {
    const [before] = portLinesOf([held(5173, 301)], sessions);
    const [after] = portLinesOf([held(5173, 301, { ports: [5173, 24678] })], sessions);
    expect(after!.key).toBe(before!.key);
    expect(portsText(after!)).toBe('5173, :24678');
  });

  it('name the server as its row shows it, one outside sessions without a session', () => {
    expect(portLinesOf([held(5173, 301)], sessions)[0]!.server).toEqual({ pid: 1, startSecond: 41, ports: [5173], sessionPid: 301 });
    expect(portLinesOf([held(5173, 301, { startedAt: null })], sessions)[0]!.server).toBeNull();
    expect(portLinesOf([outside(80, 'Sample')], sessions)[0]!.server).toMatchObject({ ports: [80], sessionPid: null });
  });

  it('leave out a session the page no longer lists, rather than call it outside', () => {
    expect(portLinesOf([held(3000, 399)], sessions)).toEqual([]);
  });

  it('keep a line that has left in its own place, and one still there once', () => {
    const all = portLinesOf([held(3000, 301), held(4000, 301), held(5000, 302)], sessions);
    const [first, middle, last] = all as [(typeof all)[0], (typeof all)[0], (typeof all)[0]];
    expect(withKeptLines([first, last], [middle, last]).map(line => line.ports[0])).toEqual([3000, 4000, 5000]);
  });
});
