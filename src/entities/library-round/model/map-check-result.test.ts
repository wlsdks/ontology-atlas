import { describe, expect, it } from 'vitest';

import { type FinishedMapCheck, createFinishedMapCheckFile, parseFinishedMapCheck } from './map-check-result';

const check: FinishedMapCheck = {
  v: 1, id: 'run-1', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null,
  concepts: 3, compared: 2, notDated: 1, leftOut: ['capabilities/ship'], partlyListed: false, hasCode: true, totalFindings: 1, tooMany: false, isFirst: false, newKnown: true,
  findings: [{ conceptId: '__proto__', rule: 'namesGoneFile', path: 'src/old.ts', date: null, daysBehind: null, isNew: true }],
};
const finding = check.findings[0];

describe('the last finished map check', () => {
  it('reads back what was written', () => {
    expect(parseFinishedMapCheck(JSON.stringify(check))).toEqual({ status: 'ok', check });
  });

  it('reads a file that does not name what it left out', () => {
    const { leftOut: _leftOut, ...unnamed } = check;
    expect(parseFinishedMapCheck(JSON.stringify(unnamed))).toEqual({ status: 'ok', check: { ...check, leftOut: [] } });
  });

  it('reads a missing file, and one whose first write was cut short, as no check', () => {
    expect(parseFinishedMapCheck(null)).toEqual({ status: 'none' });
    expect(parseFinishedMapCheck('')).toEqual({ status: 'none' });
  });

  it.each<[string, string]>([
    ['cut short', JSON.stringify(check).slice(0, 90)],
    ['another shape', '[1, 2]'],
    ['nothing at all', 'null'],
    ['another version', JSON.stringify({ ...check, v: 2 })],
    ['a rule no check has', JSON.stringify({ ...check, findings: [{ ...finding, rule: 'runThis' }] })],
    ['a path that is not text', JSON.stringify({ ...check, findings: [{ ...finding, path: { toString: 1 } }] })],
    ['a mark that is not a yes or no', JSON.stringify({ ...check, findings: [{ ...finding, isNew: 'true' }] })],
    ['a date nobody can read', JSON.stringify({ ...check, endedAt: 'last night' })],
    ['fewer found than listed', JSON.stringify({ ...check, totalFindings: 0 })],
    ['a cut list that does not say so', JSON.stringify({ ...check, totalFindings: 9 })],
    ['a new mark beside too many', JSON.stringify({ ...check, totalFindings: 9, tooMany: true })],
    ['a new mark where new is not known', JSON.stringify({ ...check, newKnown: false })],
    ['a negative count', JSON.stringify({ ...check, notDated: -1 })],
    ['a left-out concept that is not text', JSON.stringify({ ...check, leftOut: [7] })],
    ['more left-out concepts than it counted', JSON.stringify({ ...check, leftOut: ['a', 'b'] })],
    ['more left-out concepts than a check names', JSON.stringify({ ...check, notDated: 5_001, leftOut: Array(5_001).fill('a') })],
    ['more findings than a check keeps', JSON.stringify({ ...check, totalFindings: 5_001, findings: Array(5_001).fill(finding) })],
    ['text longer than any check writes', ' '.repeat(4_000_001) + JSON.stringify(check)],
    ['nesting past the parser', '['.repeat(200_000)],
  ])('says a file could not be read when it holds %s', (_name, text) => {
    expect(parseFinishedMapCheck(text)).toEqual({ status: 'unreadable' });
  });

  it('says so when the system refuses the read', async () => {
    const file = createFinishedMapCheckFile({ read: () => Promise.reject(new Error('permission denied')), write: async () => {} });
    expect(await file.read()).toEqual({ status: 'unreadable' });
  });
});
