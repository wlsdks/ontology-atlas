import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en/organization.json';
import ja from '../../../../messages/ja/organization.json';
import ko from '../../../../messages/ko/organization.json';
import zh from '../../../../messages/zh/organization.json';
import { readHandRefusal, withOneRetry } from './hand-refusal';

/** Every refusal code the hand commands answer (`docs/features/organization.md`), with the sentence and field it shows. */
const CODES: Array<[string, string, string]> = [
  ['organization-hand-type: person', 'type', 'type'],
  ['organization-hand-title: empty', 'title', 'title'],
  ['organization-hand-title-taken: organization/systems/payment-gateway', 'titleTaken', 'title'],
  ['organization-hand-basis: written', 'basis', 'basis'],
  ['organization-hand-written-by-hand', 'writtenByHand', 'basis'],
  ['organization-hand-speaker: organization/roles/nobody', 'speaker', 'by'],
  ['organization-hand-when: 2099-01-01', 'when', 'when'],
  ['organization-hand-sentence: line-break', 'sentence', 'sentence'],
  ['organization-hand-not-a-document: organization/roles/gone', 'notADocument', 'relation'],
  ['organization-hand-relation: uses', 'relation', 'relation'],
  ['organization-hand-same', 'same', 'relation'],
  ['organization-hand-claims-layout: organization/roles/lead', 'claimsLayout', 'general'],
  ['organization-hand-no-free-name: organization/roles/role-2026-12-05', 'noFreeName', 'title'],
  ['organization-hand-changed-since: organization/roles/lead.md', 'changedSince', 'general'],
  ['organization-hand-undo-linked: organization/decisions/vendor-choice', 'undoLinked', 'general'],
];

describe('a hand write refused', () => {
  it.each(CODES)('reads %s as its own sentence beside its field, with no code to show', (raw, sentence, field) => {
    expect(readHandRefusal(raw)).toMatchObject({ sentence, field, code: null });
  });

  it('names the document a taken title belongs to', () => {
    expect(readHandRefusal('organization-hand-title-taken: organization/systems/payment-gateway').taken).toBe('organization/systems/payment-gateway');
    expect(readHandRefusal('organization-hand-title: empty').taken).toBeNull();
  });

  it('reads the judge and any unknown code as the general sentence with the raw code beside it', () => {
    const judged = 'organization-hand-judged: claims[0].quote quote-not-found';
    expect(readHandRefusal(judged)).toEqual({ sentence: 'general', field: 'general', code: judged, taken: null });
    expect(readHandRefusal('organization-hand-receipt: notes/x.md')).toMatchObject({ sentence: 'general', code: 'organization-hand-receipt: notes/x.md' });
    expect(readHandRefusal(new Error('io: denied'))).toMatchObject({ sentence: 'general', code: 'io: denied' });
    expect(readHandRefusal('organization-hand-half-written', { undo: true })).toMatchObject({ sentence: 'undoGeneral', code: 'organization-hand-half-written' });
  });

  it('has every sentence it can show in all four languages', () => {
    const sentences = new Set([...CODES.map(([, sentence]) => sentence), 'titleTakenUnnamed', 'fileChanged', 'general', 'undoGeneral']);
    for (const messages of [en, ko, ja, zh]) {
      const refusal = messages.map.hand.refusal as Record<string, string>;
      for (const sentence of sentences) expect(refusal[sentence], sentence).toMatch(/\S/u);
    }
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
    expect(readHandRefusal('organization-file-changed')).toMatchObject({ sentence: 'fileChanged', code: null });
    const refused = vi.fn().mockRejectedValue('organization-hand-same');
    await expect(withOneRetry(refused)).rejects.toBe('organization-hand-same');
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
