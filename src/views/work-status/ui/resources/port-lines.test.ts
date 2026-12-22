import { describe, expect, it } from 'vitest';

import type { PortRow } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import { portLinesOf, withKeptLines } from './port-lines';

const held = (port: number, pid: number, id: number | null = 1): PortRow => ({ port, holder: { kind: 'session', pid }, tool: 'node', name: null, memoryBytes: null, stop: id === null ? null : { id } });
const outside = (port: number, name: string | null): PortRow => ({ port, holder: { kind: 'outside' }, tool: 'other', name, memoryBytes: null, stop: { id: 9 } });
const sessions = [sessionOf(1), sessionOf(2)];

describe('port lines', () => {
  it('stand with the sessions first, each by port', () => {
    const lines = portLinesOf([outside(80, 'Sample'), held(5173, 302), held(3000, 301)], sessions);
    expect(lines.map(line => line.port)).toEqual([3000, 5173, 80]);
  });

  it('are two for two programs on one port', () => {
    const lines = portLinesOf([outside(5000, 'Sample B'), outside(5000, 'Sample A'), held(5000, 301), held(5000, 302)], sessions);
    expect(new Set(lines.map(line => line.key)).size).toBe(4);
    expect(lines.map(line => line.session?.number ?? line.name)).toEqual([1, 2, 'Sample A', 'Sample B']);
  });

  it('offer no stop outside sessions, whatever the read says', () => {
    expect(portLinesOf([outside(80, 'Sample')], sessions)[0]!.offer).toBeNull();
  });

  it('leave out a session the page no longer lists, rather than call it outside', () => {
    expect(portLinesOf([held(3000, 399)], sessions)).toEqual([]);
  });

  it('keep a line that has left in its own place, and one still there once', () => {
    const all = portLinesOf([held(3000, 301), held(4000, 301), held(5000, 302)], sessions);
    const [first, middle, last] = all as [(typeof all)[0], (typeof all)[0], (typeof all)[0]];
    expect(withKeptLines([first, last], [middle, last]).map(line => line.port)).toEqual([3000, 4000, 5000]);
  });
});
