import { describe, expect, it, vi } from 'vitest';

import { askInParts } from './ask-in-parts';
import { NOTES_PER_QUESTION_MAX } from './validation-protocol';

describe('a long list of notes is asked in parts', () => {
  it('keeps the order and never names more than one question may', async () => {
    const slugs = Array.from({ length: NOTES_PER_QUESTION_MAX * 2 + 1 }, (_, index) => `note-${index}`);
    let asking = 0;
    const ask = vi.fn(async (part: string[]) => {
      asking += 1;
      expect(asking).toBe(1);
      await Promise.resolve();
      asking -= 1;
      return part.map((slug) => slug.toUpperCase());
    });
    await expect(askInParts(slugs, ask)).resolves.toEqual(slugs.map((slug) => slug.toUpperCase()));
    expect(ask.mock.calls.map(([part]) => part.length)).toEqual([NOTES_PER_QUESTION_MAX, NOTES_PER_QUESTION_MAX, 1]);
  });

  it('asks nothing for no notes', async () => {
    const ask = vi.fn();
    await expect(askInParts([], ask)).resolves.toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});
