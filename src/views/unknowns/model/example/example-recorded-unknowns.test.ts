import { describe, expect, it } from 'vitest';

import englishContent from '@/entities/docs-vault/data/sample-storefront.content.json';
import koreanOverlay from '@/entities/docs-vault/data/sample-storefront.ko.json';
import { exampleRecordedUnknowns } from './example-recorded-unknowns';

const english = new Map(Object.entries(englishContent as Record<string, string>));
const korean = new Map([...english, ...Object.entries((koreanOverlay as { content: Record<string, string> }).content)]);

describe('exampleRecordedUnknowns', () => {
  it('reads the sample open questions with real slugs, a question, a run and an unread line', () => {
    const { rows } = exampleRecordedUnknowns(english);
    const recorded = rows.filter((row) => row.state !== 'raised');

    expect(recorded.map(({ slug, state }) => [slug, state])).toEqual([
      ['capabilities/order-partial-cancel', 'needsRun'],
      ['capabilities/refund-review', 'question'],
      ['domains/inventory', 'unread'],
    ]);
    expect(recorded[1]!.statement).toBe('Does a partial refund give back the points earned on the refunded items?');
  });

  it('reads the Korean overlay lines on the same slugs and lines', () => {
    const englishRows = exampleRecordedUnknowns(english).rows;
    const koreanRows = exampleRecordedUnknowns(korean).rows;

    expect(koreanRows.map(({ slug, state }) => [slug, state])).toEqual(englishRows.map(({ slug, state }) => [slug, state]));
    expect(koreanRows.find((row) => row.slug === 'domains/inventory')!.statement).toMatch(/[가-힣]/);
  });

  it('puts a reserved document first with its review note, and counts only concept documents', () => {
    const texts = new Map([
      ['notes/plain', '# A note\n\n## Open questions\n\n- Not a concept?\n'],
      ['capabilities/refund', '---\nkind: capability\nreview_state: human_decides\nreview_note: "Who signs off?"\n---\n\n## Open questions\n\n- [ ] Run it.\n- [x] Done.\n'],
    ]);

    expect(exampleRecordedUnknowns(texts)).toEqual({
      rows: [
        { slug: 'capabilities/refund', line: null, statement: 'Who signs off?', state: 'raised', paths: [] },
        { slug: 'capabilities/refund', line: 9, statement: 'Run it.', state: 'needsRun', paths: [] },
      ],
      documentsRead: 1,
      documentsUnreadable: 0,
    });
  });
});
