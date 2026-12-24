import { describe, expect, it } from 'vitest';

import englishContent from '@/entities/docs-vault/data/sample-storefront.content.json';
import koreanOverlay from '@/entities/docs-vault/data/sample-storefront.ko.json';
import type { RecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { askTextCommand } from '@/tests/helpers/text-commands';

/** The example's texts, asked as `useExampleUnknowns` asks them. */
const unknownsOf = (texts: ReadonlyMap<string, string>) => askTextCommand<RecordedUnknowns>('recorded_unknowns_in_texts', { notes: [...texts] });

const english = new Map(Object.entries(englishContent as Record<string, string>));
const korean = new Map([...english, ...Object.entries((koreanOverlay as { content: Record<string, string> }).content)]);

describe('the bundled example’s unknowns', () => {
  it('reads the sample open questions with real slugs, a question, a run and an unread line', async () => {
    const { rows } = await unknownsOf(english);
    const recorded = rows.filter((row) => row.state !== 'raised');

    expect(recorded.map(({ slug, state }) => [slug, state])).toEqual([
      ['capabilities/order-partial-cancel', 'needsRun'],
      ['capabilities/refund-review', 'question'],
      ['domains/inventory', 'unread'],
    ]);
    expect(recorded[1]!.statement).toBe('Does a partial refund give back the points earned on the refunded items?');
  });

  it('reads the Korean overlay lines on the same slugs and lines', async () => {
    const englishRows = (await unknownsOf(english)).rows;
    const koreanRows = (await unknownsOf(korean)).rows;

    expect(koreanRows.map(({ slug, state }) => [slug, state])).toEqual(englishRows.map(({ slug, state }) => [slug, state]));
    expect(koreanRows.find((row) => row.slug === 'domains/inventory')!.statement).toMatch(/[가-힣]/);
  });
});
