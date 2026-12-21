import { describe, expect, it } from 'vitest';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { figureWidthOf, leadLineDropped, rowGeometryOf, waitStartOf } from './row-geometry';

type Shape = Pick<RunningAgent, 'ask' | 'lines' | 'line' | 'subagents' | 'fold'>;
const working: Shape = { ask: null, lines: 1, line: { kind: 'noStep', sinceMs: null }, subagents: [], fold: null };
const ask = { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', terminal: null, folder: '/repo', question: null, push: null, step: null, sinceMs: null } as const;
const fold = { count: 9, longest: null, open: false, lane: { steps: [], startedAtMs: null } };

describe('rowGeometryOf', () => {
  it('stands a working row on its name and one line, a line per subagent below', () => {
    expect(rowGeometryOf(working)).toMatchObject({ height: 76, stepTop: 40, extraTops: [], leadStrandY: 50 });
    expect(rowGeometryOf({ ...working, lines: 3 })).toMatchObject({ height: 124, extraTops: [64, 88] });
  });

  it('gives a waiting row its question, command and answer, its lane through the question', () => {
    const geometry = rowGeometryOf({ ...working, ask });
    expect(geometry).toMatchObject({ height: 116, leadStrandY: 28, extraTops: [] });
    expect(geometry.silhouetteHeight).toBe(23);
  });

  it('gives a lead that only waits on subagents two lines: its name, then the fold in its line', () => {
    const waiting: Shape = { ...working, lines: 2, line: { kind: 'waitsForSubagents', count: 9, sinceMs: 0 }, fold };
    expect(leadLineDropped(waiting)).toBe(true);
    expect(rowGeometryOf(waiting)).toMatchObject({ height: 76, extraTops: [40] });
    expect(leadLineDropped({ ...waiting, fold: null })).toBe(false);
  });
});

describe('waitStartOf', () => {
  it('counts from the request, else from the last sign, and is null for a row that does not wait', () => {
    const agent = { ask: { ...ask, sinceMs: 5_000 }, lastSignAtMs: 3_000 } as unknown as RunningAgent;
    expect(waitStartOf(agent)).toBe(5_000);
    expect(waitStartOf({ ...agent, ask } as unknown as RunningAgent)).toBe(3_000);
    expect(waitStartOf({ ...agent, ask: null } as unknown as RunningAgent)).toBeNull();
  });
});

describe('figureWidthOf', () => {
  it('rounds the clock to the unit of 4', () => {
    expect(figureWidthOf(1000, 0.36)).toBe(360);
    expect(figureWidthOf(1001, 0.3)).toBe(300);
  });
});
