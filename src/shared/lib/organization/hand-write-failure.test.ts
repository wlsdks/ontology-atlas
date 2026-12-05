import { describe, expect, it, vi } from 'vitest';

import { handRefusalOf, isFileChanged, withOneRetry } from './hand-write-failure';

describe('a hand write refused', () => {
  it('reads its code and detail, bare or with a detail, and nothing from another failure', () => {
    expect(handRefusalOf('organization-hand-not-a-number: about 9')).toEqual({ code: 'not-a-number', detail: 'about 9' });
    expect(handRefusalOf('organization-hand-written-by-hand')).toEqual({ code: 'written-by-hand', detail: '' });
    expect(handRefusalOf(new Error('organization-hand-same'))).toEqual({ code: 'same', detail: '' });
    expect(handRefusalOf('organization-file-changed: organization/_log.md')).toBeNull();
    expect(handRefusalOf('io: denied')).toBeNull();
  });
});

describe('a hand write when the folder changed under it', () => {
  it('is tried once more and answers the second call', async () => {
    const write = vi.fn().mockRejectedValueOnce('organization-file-changed: organization/_log.md').mockResolvedValueOnce('written');
    await expect(withOneRetry(write)).resolves.toBe('written');
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('refuses as the folder changed when the second call meets a change too, and never retries another refusal', async () => {
    const changed = vi.fn().mockRejectedValue('organization-file-changed');
    await expect(withOneRetry(changed)).rejects.toBe('organization-file-changed');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(isFileChanged('organization-file-changed')).toBe(true);
    expect(isFileChanged('organization-file-changedx')).toBe(false);
    const refused = vi.fn().mockRejectedValue('organization-hand-same');
    await expect(withOneRetry(refused)).rejects.toBe('organization-hand-same');
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
