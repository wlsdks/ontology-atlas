import { describe, expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';

import { documentBodiesOf, keptDocumentsOf } from './document-rows';

const doc = (path: string): VaultDoc => ({ slug: path.replace(/\.md$/, ''), path, title: path, tags: [], frontmatter: {}, updatedAt: '', linksOut: [] });
const documents = Array.from({ length: 10 }, (_, at) => doc(`d${at}.md`));
const bitsOf = (kept: string | undefined) => (kept === undefined ? undefined : Array.from(atob(kept), (unit) => unit.charCodeAt(0)));

describe('keptDocumentsOf', () => {
  it('sends nothing when the palette lists every document', () => {
    expect(keptDocumentsOf(documents, documents)).toBeUndefined();
    expect(keptDocumentsOf(documents, [...documents].reverse())).toBeUndefined();
  });

  it('sets one bit per listed document, lowest bit first, over whole bytes', () => {
    expect(bitsOf(keptDocumentsOf(documents, [documents[0]!, documents[9]!]))).toEqual([0b1, 0b10]);
    expect(bitsOf(keptDocumentsOf(documents, []))).toEqual([0, 0]);
  });
});

describe('documentBodiesOf', () => {
  it('names the hits by snapshot position, leaves unlisted paths out and keeps the limit', () => {
    expect(documentBodiesOf(documents, '/vault', ['d3.md', 'gone.md', 'd1.md', 'd2.md'], 2)).toEqual({ rootPath: '/vault', documents: [3, 1] });
    expect(documentBodiesOf(documents, '/vault', ['gone.md'], 2)).toBeNull();
  });
});
