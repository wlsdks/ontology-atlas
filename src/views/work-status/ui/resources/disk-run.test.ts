import { expect, it } from 'vitest';

import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';

import { diskNow, idleDisk, withAnswer, type DiskRun } from './disk-run';

const answers = buildOutputAnswers();
const pressed = (run: DiskRun, state: 'sent' | 'settled', isRefused = false): DiskRun => ({ ...run, press: { step: 'incremental', state, isRefused, isStopWanted: false } });
const read = withAnswer(idleDisk('/shop'), answers.somethingToClear);

it('clears from the press until an answer asked for after its end, whatever is read meanwhile', () => {
  const sent = withAnswer(pressed(read, 'sent'), answers.somethingToClear);
  expect(diskNow(sent)?.clearing?.phase).toBe('clearing');
  const settled = pressed(sent, 'settled');
  expect(diskNow(settled)?.clearing?.phase).toBe('clearing');
  const told = withAnswer(settled, answers.endedAndMeasuring);
  expect(diskNow(told)).toEqual(answers.endedAndMeasuring);
  expect([sent.endings, told.endings]).toEqual([0, 1]);
});

it('counts an end once, also of a clear it did not press', () => {
  const clearing = withAnswer(idleDisk('/shop'), answers.clearing);
  const ended = withAnswer(clearing, answers.endedAndMeasuring);
  expect([clearing.endings, ended.endings, withAnswer(ended, answers.endedWithMore).endings]).toEqual([0, 1, 1]);
});

it('says that a refused press failed, until a clear goes on', () => {
  const refused = withAnswer(pressed(read, 'settled', true), answers.somethingToClear);
  expect(diskNow(refused)?.lastClear?.ending.kind).toBe('failed');
  expect(refused.endings).toBe(1);
  const other = withAnswer(refused, answers.clearing);
  expect(diskNow(withAnswer(other, answers.endedWithMore))).toEqual(answers.endedWithMore);
});

it('moves the bar for space a clear freed, never for a reading of its own', () => {
  const freer = { ...answers.somethingToClear, freeBytes: answers.somethingToClear.freeBytes * 1.1 };
  expect(withAnswer(read, freer).hasFreed).toBe(false);
  const clearing = withAnswer(read, answers.clearing);
  expect(clearing.hasFreed).toBe(false);
  expect(withAnswer(clearing, { ...answers.clearing, freeBytes: freer.freeBytes }).hasFreed).toBe(true);
  expect(withAnswer(clearing, answers.endedWithMore).hasFreed).toBe(true);
});

it('keeps what is known through a failed ask', () => {
  expect(diskNow(withAnswer(read, 'failed'))).toEqual(answers.somethingToClear);
  expect(withAnswer(idleDisk('/shop'), 'failed')).toMatchObject({ isAnswered: true, read: null });
});
