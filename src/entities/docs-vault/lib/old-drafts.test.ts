// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { readEditorDraft, type EditorDraft } from './editor-draft';
import { DRAFT_STORAGE_PREFIX, documentDraftScope, documentsWithUnsavedText } from './editor-text';
import { carryOldDrafts, oldDraftsCarried } from './old-drafts';

const SHOP = '/Users/p/shop/ontology';
const BANK = '/Users/p/bank/ontology';
const OLD_KEY = `${DRAFT_STORAGE_PREFIX}local:ontology:wiki/page`;
const kept: EditorDraft = { slug: 'wiki/page', content: 'mine', diskContent: 'as read', updatedAt: 1 };

async function openFolder({ text = 'as read' as string | null, isOnlyOneNamed = true } = {}) {
  localStorage.setItem(OLD_KEY, JSON.stringify(kept));
  carryOldDrafts({ folderPath: SHOP, names: ['ontology'], isOnlyOneNamed: async () => isOnlyOneNamed, textOf: async () => text });
  await oldDraftsCarried(documentDraftScope(SHOP));
}
const shown = (folder: string) => readEditorDraft(documentDraftScope(folder), 'wiki/page');

afterEach(() => localStorage.clear());

describe('whose a draft is', () => {
  it('tells two folders of one name apart, and one folder from itself never', () => {
    expect(documentDraftScope(SHOP)).not.toBe(documentDraftScope(BANK));
    expect(documentDraftScope(`${SHOP}/`)).toBe(documentDraftScope(SHOP));
    expect(documentDraftScope('/Users/p/상점'.normalize('NFD'))).toBe(documentDraftScope('/Users/p/상점'));
  });
});

describe('drafts kept by the folder name alone', () => {
  it('takes one over when it was made from exactly the text the page holds here', async () => {
    await openFolder();
    expect(shown(SHOP)).toEqual(kept);
    expect(localStorage.getItem(OLD_KEY)).toBeNull();
    expect(documentsWithUnsavedText(BANK)).toEqual([]);
  });

  it.each([
    ['the page reads otherwise here', { text: 'another text' }],
    ['the page is not in this folder', { text: null }],
    ['another known folder has the name', { isOnlyOneNamed: false }],
  ])('leaves it in storage and shows it nowhere when %s', async (_why, folder) => {
    await openFolder(folder);
    expect(shown(SHOP)).toBeNull();
    expect(documentsWithUnsavedText(SHOP)).toEqual([]);
    expect(localStorage.getItem(OLD_KEY)).toBe(JSON.stringify(kept));
  });
});
