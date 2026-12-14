import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import { passageLabelFor, sourceCitationWords } from './passage-label';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'library' }) as unknown as Parameters<typeof sourceCitationWords>[2];
const place = (path: string, anchor: string) => sourceCitationWords({ path, anchor }, { nameFile: false }, t).place;

describe('the place a citation names', () => {
  it('counts pages in a PDF only: a Word file has none, and its p1 is what stands under no heading', () => {
    expect(place('sources/plan.pdf', 'p1')).toBe('page 1');
    expect(place('sources/policy.docx', 'p1')).toBe('the part with no heading');
    expect(place('sources/POLICY.DOCX', 'p1')).toBe('the part with no heading');
  });
});

describe('the label of a passage that was read', () => {
  const unit = (over: object) => [{ anchor: 'h:records', text: 'Held for five years.', kind: 'paragraph' as const, ...over }];

  it('names a heading by its own words, and a workbook row by its sheet, only when the reader gave them', () => {
    expect(passageLabelFor('h:records', unit({ heading: 'Records' }), 'sources/a.docx')).toEqual({ kind: 'heading', title: 'Records' });
    expect(passageLabelFor('h:records', unit({ kind: 'heading', heading: null, text: 'Records' }), 'sources/a.docx')).toEqual({ kind: 'heading', title: 'Records' });
    expect(passageLabelFor('h:records', [], 'sources/a.docx')).toEqual({ kind: 'anchor' });
    expect(passageLabelFor('s2r3', unit({ anchor: 's2r3', kind: 'row', sheet: 'Quarterly' }), 'sources/a.xlsx')).toEqual({ kind: 'sheet-row', sheet: 'Quarterly', row: 3 });
    expect(passageLabelFor('s2r3', [], 'sources/a.xlsx')).toEqual({ kind: 'sheet-row', sheet: '2', row: 3 });
    expect(passageLabelFor('r3', [], 'sources/a.csv')).toEqual({ kind: 'record', number: 3 });
  });
});
