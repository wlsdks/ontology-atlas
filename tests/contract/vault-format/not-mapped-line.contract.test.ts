import { describe, expect, it } from 'vitest';

import { heldJudgement } from '@/tests/helpers/held-judgement';

import { NOT_MAPPED_LINE_CASES, notMappedCaseBody } from '../../fixtures/not-mapped-line-cases.mjs';

/**
 * The server refuses finalize until the project's first summary line carries its
 * measure, and the app offers mapping the rest from that line; if they read
 * different lines, or the same line differently, the person sees a share the
 * server never measured. The table states what the line reads as.
 */
describe('the Not mapped yet summary line reads as the table states in the app', () => {
  it.each(NOT_MAPPED_LINE_CASES.map((testCase) => [testCase.name, testCase] as const))('%s', async (_name, testCase) => {
    const folder = await heldJudgement({ shop: `---\nkind: project\ntitle: Shop\n---\n${notMappedCaseBody(testCase)}` });
    expect(folder.row('shop').notMappedAreas ?? null).toEqual(testCase.expected);
  });
});
