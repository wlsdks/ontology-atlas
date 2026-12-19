import { describe, expect, it, vi } from 'vitest';

import { askInParts } from './ask-in-parts';
import type { OpenVaultIdentity } from './open-vault-protocol';
import { NOTES_PER_QUESTION_MAX } from './validation-protocol';

const SLUGS = Array.from({ length: NOTES_PER_QUESTION_MAX * 2 + 1 }, (_, index) => `note-${index}`);

/** The folder held at each asking; the last one stays. */
const heldAt = (...held: OpenVaultIdentity[]) => async <Value>(ask: (at: OpenVaultIdentity) => Promise<Value>) =>
  ask(held.length > 1 ? held.shift()! : held[0]!);

describe('a long list of notes is asked in parts', () => {
  it('keeps the order and asks one part at a time, at the revision held then', async () => {
    let asking = 0;
    const ask = vi.fn(async (_at: OpenVaultIdentity, part: string[]) => {
      asking += 1;
      expect(asking).toBe(1);
      await Promise.resolve();
      asking -= 1;
      return part.map((slug) => slug.toUpperCase());
    });
    const folder = heldAt({ openId: 1, revision: 4 }, { openId: 1, revision: 5 });
    await expect(askInParts(SLUGS, folder, ask)).resolves.toEqual(SLUGS.map((slug) => slug.toUpperCase()));
    expect(ask.mock.calls.map(([at, part]) => [at.revision, part.length])).toEqual([[4, NOTES_PER_QUESTION_MAX], [5, NOTES_PER_QUESTION_MAX], [5, 1]]);
  });

  it('never joins the answers of two folders', async () => {
    const ask = vi.fn(async (_at: OpenVaultIdentity, part: string[]) => part);
    const folder = heldAt({ openId: 1, revision: 4 }, { openId: 2, revision: 1 });
    await expect(askInParts(SLUGS, folder, ask)).rejects.toMatchObject({ code: 'stale-open' });
    expect(ask).toHaveBeenCalledOnce();
  });

  it('asks nothing for no notes', async () => {
    const ask = vi.fn();
    await expect(askInParts([], heldAt({ openId: 1, revision: 1 }), ask)).resolves.toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});
