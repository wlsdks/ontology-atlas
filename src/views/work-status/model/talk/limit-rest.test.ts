import { expect, it } from 'vitest';

import { limitRestOf } from './limit-rest';

const MINUTE = 60_000;
const HIT = Date.UTC(2027, 0, 2, 12, 54);
const at = (minutes: number) => HIT + minutes * MINUTE;

it('fills up to the reset, which Claude Code waits for by itself within a day', () => {
  expect(limitRestOf({ is: 'ahead', atMs: at(200) }, HIT, at(50))).toEqual({ is: 'waits', untilMs: at(200), passed: 0.25, goesOnItself: true });
  expect(limitRestOf({ is: 'ahead', atMs: at(3_000) }, HIT, HIT)).toMatchObject({ passed: 0, goesOnItself: false });
});

it('offers a press only once Claude Code had its time to go on', () => {
  expect(limitRestOf({ is: 'passed', atMs: at(200) }, HIT, at(201))).toEqual({ is: 'starts' });
  expect(limitRestOf({ is: 'passed', atMs: at(200) }, HIT, at(202))).toEqual({ is: 'canGoOn' });
  expect(limitRestOf({ is: 'passed', atMs: at(3_000) }, HIT, at(3_000)), 'it waited for none this far away').toEqual({ is: 'canGoOn' });
  expect(limitRestOf({ is: 'passed', atMs: null }, HIT, at(300))).toEqual({ is: 'canGoOn' });
});

it('guesses no time', () => {
  expect(limitRestOf({ is: 'unknown' }, HIT, at(900))).toEqual({ is: 'unknown' });
});
