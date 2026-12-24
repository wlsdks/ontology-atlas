import { expect, it } from 'vitest';

import { documentDraftScope, editorHoldsText, holdEditorText } from './editor-text';

it('knows a Korean document by its name whether a disk spells it whole or in parts', () => {
  const release = holdEditorText(documentDraftScope('/Users/me/상점'), '결정');
  expect(editorHoldsText(`/Users/me/${'상점'.normalize('NFD')}`, `${'결정'.normalize('NFD')}.md`)).toBe(true);
  release();
  expect(editorHoldsText('/Users/me/상점', '결정.md')).toBe(false);
});
