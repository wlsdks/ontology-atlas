import { describe, expect, it } from 'vitest';

import { buildRepairRequest, REPAIR_PROBLEMS_LIMIT } from './repair-request';

/** The text of each fenced data block, in order. */
function dataBlocks(text: string): string[] {
  const blocks: string[] = [];
  const fence = /^(`{3,})data\n([\s\S]*?)\n\1$/gm;
  for (let match = fence.exec(text); match; match = fence.exec(text)) blocks.push(match[2]!);
  return blocks;
}

const MISQUOTED = { where: 'organization/roles/lead claim 2', code: 'quote-not-in-source', detail: 'I run | every refund' };
const UNLINKED = { where: 'organization/roles/lead claim 3', code: 'target-missing', detail: 'organization/units/claims' };
const ELSEWHERE = { where: 'wiki/notes', code: 'unreadable', detail: 'x' };

describe('buildRepairRequest', () => {
  for (const locale of ['en', 'ko']) {
    it(`lists each organization problem as document | sentence inside a data block, and nothing else (${locale})`, () => {
      const text = buildRepairRequest({ vaultRoot: '/Users/me/acme', problems: [MISQUOTED, UNLINKED, ELSEWHERE], locale });
      const [folder, problems] = dataBlocks(text);
      expect(folder).toBe('/Users/me/acme');
      expect(problems!.split('\n')).toEqual([
        'organization/roles/lead claim 2 | the quote is not in its source word for word ("I run / every refund"); copy it exactly from the file.',
        'organization/roles/lead claim 3 | no document organization/units/claims exists; write it, or link one that exists.',
      ]);
      expect(text).not.toContain('wiki/notes');
      // The same rules as the first request travel with the repair.
      expect(text).toContain(locale === 'en' ? 'Never add or remove `ruled_out`.' : '`ruled_out` 은 더하지도 지우지도 마.');
    });
  }

  it(`names at most ${REPAIR_PROBLEMS_LIMIT} problems and says how many more wait`, () => {
    const problems = Array.from({ length: REPAIR_PROBLEMS_LIMIT + 3 }, (_, index) => ({ ...MISQUOTED, where: `organization/roles/r${index}` }));
    const text = buildRepairRequest({ vaultRoot: '/v', problems, locale: 'en' });
    expect(dataBlocks(text)[1]!.split('\n')).toHaveLength(REPAIR_PROBLEMS_LIMIT);
    expect(text).toContain('There are 3 more problems');
  });
});
