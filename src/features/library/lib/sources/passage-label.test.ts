import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import { sourceCitationWords } from './passage-label';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'library' }) as unknown as Parameters<typeof sourceCitationWords>[2];
const place = (path: string, anchor: string) => sourceCitationWords({ path, anchor }, { nameFile: false }, t).place;

describe('the place a citation names', () => {
  it('counts pages in a PDF only: a Word file has none, and its p1 is what stands under no heading', () => {
    expect(place('sources/plan.pdf', 'p1')).toBe('page 1');
    expect(place('sources/policy.docx', 'p1')).toBe('the part with no heading');
    expect(place('sources/POLICY.DOCX', 'p1')).toBe('the part with no heading');
  });
});
