import { describe, expect, it } from 'vitest';

import type { HandRecord } from '../contract';
import { recordsByTurn, type TurnOfRecords } from './records-by-turn';

const record = (id: string, startedAt = '2026-12-27T05:00:00.000Z') => ({ id, startedAt }) as HandRecord;
const turn = (id: string, more: Partial<TurnOfRecords> = {}): TurnOfRecords => ({ id, beganAtMs: null, answers: [], usedHand: true, ...more });
const idsOf = (map: ReadonlyMap<string, readonly HandRecord[]>) => [...map].map(([turn, records]) => [turn, records.map(({ id }) => id)]);

describe('recordsByTurn', () => {
  it('puts a record under the turn whose answer names it, however the answer is wrapped', () => {
    const turns = [
      turn('one', { answers: [[{ content: { text: 'pressed\natlas-record: 7f' } }]] }),
      turn('two', { answers: ['done\natlas-record: 80'] }),
    ];
    expect(idsOf(recordsByTurn(turns, [record('7f'), record('80')]))).toEqual([['one', ['7f']], ['two', ['80']]]);
  });

  it('gives a record no answer names to the turn that was running when it began', () => {
    const began = Date.parse('2026-12-27T04:59:58.000Z');
    const turns = [turn('one', { beganAtMs: began }), turn('two', { beganAtMs: began + 60_000 })];
    expect(idsOf(recordsByTurn(turns, [record('7f')]))).toEqual([['one', ['7f']]]);
  });

  it('takes no name that stands within other words', () => {
    expect(recordsByTurn([turn('one', { usedHand: false, answers: ['the note says atlas-record: 7f', 'atlas-record: 7f is what it says'] })], [record('7f')]).size).toBe(0);
  });

  it('leaves out a record no turn on screen can claim', () => {
    expect(recordsByTurn([turn('one', { usedHand: false, answers: ['nothing here'] })], [record('7f')]).size).toBe(0);
  });

  const at = (minute: number) => `2026-12-27T05:0${minute}:00.000Z`;

  it('gives a stopped press, which has no answer, to the one turn between its neighbours that used the hand', () => {
    const turns = [
      turn('first', { answers: ['atlas-record: a'] }),
      turn('talk', { usedHand: false }),
      turn('stopped'),
      turn('last', { answers: ['atlas-record: c'] }),
    ];
    expect(idsOf(recordsByTurn(turns, [record('a', at(1)), record('b', at(2)), record('c', at(3))]))).toEqual([['first', ['a']], ['stopped', ['b']], ['last', ['c']]]);
  });

  it('places none where the turns and the records do not match in number', () => {
    const turns = [turn('refused'), turn('stopped'), turn('last', { answers: ['atlas-record: c'] })];
    expect(idsOf(recordsByTurn(turns, [record('b', at(2)), record('c', at(3))]))).toEqual([['last', ['c']]]);
  });
});
