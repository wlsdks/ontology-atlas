import { describe, expect, it } from 'vitest';

import type { HandRecord } from '../contract';
import { recordsByTurn } from './records-by-turn';

const record = (id: string, startedAt = '2026-12-27T05:00:00.000Z') => ({ id, startedAt }) as HandRecord;
const idsOf = (map: ReadonlyMap<string, readonly HandRecord[]>) => [...map].map(([turn, records]) => [turn, records.map(({ id }) => id)]);

describe('recordsByTurn', () => {
  it('puts a record under the turn whose answer names it, however the answer is wrapped', () => {
    const turns = [
      { id: 'one', beganAtMs: null, answers: [[{ content: { text: 'pressed\natlas-record: 7f' } }]] },
      { id: 'two', beganAtMs: null, answers: ['done\natlas-record: 80'] },
    ];
    expect(idsOf(recordsByTurn(turns, [record('7f'), record('80')]))).toEqual([['one', ['7f']], ['two', ['80']]]);
  });

  it('gives a record no answer names to the turn that was running when it began', () => {
    const began = Date.parse('2026-12-27T04:59:58.000Z');
    const turns = [{ id: 'one', beganAtMs: began, answers: [] }, { id: 'two', beganAtMs: began + 60_000, answers: [] }];
    expect(idsOf(recordsByTurn(turns, [record('7f')]))).toEqual([['one', ['7f']]]);
  });

  it('leaves out a record no turn on screen can claim', () => {
    expect(recordsByTurn([{ id: 'one', beganAtMs: null, answers: ['nothing here'] }], [record('7f')]).size).toBe(0);
  });
});
