import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftStorageKey } from '@/entities/docs-vault';
import {
  clearEditorDraft,
  moveEditorDraft,
  parseEditorDraft,
  readEditorDraft,
  resolveLoadedContent,
  settleSavedDraft,
  writeEditorDraft,
  type EditorDraft,
} from './editor-draft';

const draft: EditorDraft = {
  slug: 'wiki/page',
  content: 'my edit',
  diskContent: 'disk v1',
  diskMtime: 100,
  updatedAt: 5,
};

afterEach(() => window.localStorage.clear());

describe('draft storage', () => {
  it('keys a draft by vault and slug so two folders never share one', () => {
    expect(draftStorageKey('vault-a', 'page')).not.toBe(draftStorageKey('vault-b', 'page'));
  });

  it('reads back what it wrote, and nothing after clear', () => {
    writeEditorDraft('vault-a', draft);
    expect(readEditorDraft('vault-a', draft.slug)).toEqual(draft);
    expect(readEditorDraft('vault-b', draft.slug)).toBeNull();
    clearEditorDraft('vault-a', draft.slug);
    expect(readEditorDraft('vault-a', draft.slug)).toBeNull();
  });

  it('never reads a slug-only key written before drafts carried the vault', () => {
    window.localStorage.setItem('ontology-atlas:docs-vault-editor-draft:wiki/page', JSON.stringify(draft));
    expect(readEditorDraft('vault-a', draft.slug)).toBeNull();
  });
});

describe('settleSavedDraft', () => {
  it('drops the draft that is the text just saved, and keeps words typed since as an edit of it', () => {
    writeEditorDraft('vault-a', draft);
    settleSavedDraft('vault-a', draft.slug, 'my edit', 'my edit\n');
    expect(readEditorDraft('vault-a', draft.slug)).toBeNull();

    writeEditorDraft('vault-a', { ...draft, content: 'my edit and more' });
    settleSavedDraft('vault-a', draft.slug, 'my edit', 'my edit\n');
    const kept = readEditorDraft('vault-a', draft.slug);
    expect(kept).toMatchObject({ content: 'my edit and more', diskContent: 'my edit\n' });
    expect(resolveLoadedContent(kept, 'my edit\n', 200)).toMatchObject({ content: 'my edit and more', diskChangedSinceDraft: false });
  });

  it('keeps words put aside, whichever text was saved over them', () => {
    writeEditorDraft('vault-a', { ...draft, aside: ['earlier'] });
    settleSavedDraft('vault-a', draft.slug, 'my edit', 'my edit');
    expect(readEditorDraft('vault-a', draft.slug)).toMatchObject({ content: 'my edit', diskContent: 'my edit', aside: ['earlier'] });
  });
});

describe('moveEditorDraft', () => {
  it('takes the draft to the new name as an edit of the text the move left on disk', async () => {
    writeEditorDraft('vault-a', { ...draft, content: 'slug: wiki/page\nmy edit', diskContent: 'slug: wiki/page' });
    await moveEditorDraft('vault-a', 'wiki/page', 'wiki/renamed', async (text) => text.replace('wiki/page', 'wiki/renamed'));
    expect(readEditorDraft('vault-a', 'wiki/page')).toBeNull();
    const moved = readEditorDraft('vault-a', 'wiki/renamed');
    expect(resolveLoadedContent(moved, 'slug: wiki/renamed', 200)).toMatchObject({
      content: 'slug: wiki/renamed\nmy edit', loadedText: 'slug: wiki/renamed', diskChangedSinceDraft: false,
    });
  });

  it('takes a text it cannot change along as it was, and makes no draft where none waits', async () => {
    const refused = () => Promise.reject(new Error('refused'));
    await moveEditorDraft('vault-a', 'wiki/page', 'wiki/renamed', refused);
    expect(readEditorDraft('vault-a', 'wiki/renamed')).toBeNull();
    writeEditorDraft('vault-a', draft);
    await moveEditorDraft('vault-a', 'wiki/page', 'wiki/renamed', refused);
    expect(readEditorDraft('vault-a', 'wiki/renamed')?.content).toBe('my edit');
  });

  it('keeps the draft under the old name when the storage has no room for the new one', async () => {
    writeEditorDraft('vault-a', draft);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    await moveEditorDraft('vault-a', 'wiki/page', 'wiki/renamed', async (text) => text);
    full.mockRestore();
    expect(readEditorDraft('vault-a', 'wiki/page')?.content).toBe('my edit');
  });
});

describe('parseEditorDraft', () => {
  it('accepts a draft without an mtime', () => {
    const { diskMtime: _omitted, ...legacy } = draft;
    expect(parseEditorDraft(JSON.stringify(legacy), draft.slug)).toEqual(legacy);
  });

  it('refuses a draft for another slug, a wrong field type, or broken JSON', () => {
    expect(parseEditorDraft(JSON.stringify(draft), 'other')).toBeNull();
    expect(parseEditorDraft(JSON.stringify({ ...draft, content: 3 }), draft.slug)).toBeNull();
    expect(parseEditorDraft(JSON.stringify({ ...draft, diskMtime: '100' }), draft.slug)).toBeNull();
    expect(parseEditorDraft(JSON.stringify({ ...draft, updatedAt: undefined }), draft.slug)).toBeNull();
    expect(parseEditorDraft('{not json', draft.slug)).toBeNull();
  });
});

describe('resolveLoadedContent', () => {
  it('opens the disk text when there is no draft or the draft equals it', () => {
    expect(resolveLoadedContent(null, 'disk v1', 200)).toEqual({
      content: 'disk v1',
      loadedText: 'disk v1',
      loadedMtime: 200,
      diskChangedSinceDraft: false,
      legacyDraftConflict: false,
      aside: [],
    });
    expect(resolveLoadedContent({ ...draft, content: 'disk v1' }, 'disk v1', 200).content).toBe('disk v1');
  });

  it('restores a draft written against the disk text it still sees', () => {
    expect(resolveLoadedContent(draft, 'disk v1', 200)).toEqual({
      content: 'my edit',
      loadedText: 'disk v1',
      loadedMtime: 200,
      diskChangedSinceDraft: false,
      legacyDraftConflict: false,
      aside: [],
    });
  });

  it('keeps the draft but saves against the text it was written on when the disk moved on', () => {
    expect(resolveLoadedContent(draft, 'disk v2', 200)).toMatchObject({
      content: 'my edit',
      loadedText: 'disk v1',
      loadedMtime: 100,
      diskChangedSinceDraft: true,
      legacyDraftConflict: false,
    });
  });

  it('flags a draft that cannot say which disk version it was written on', () => {
    const { diskMtime: _omitted, ...legacy } = draft;
    expect(resolveLoadedContent(legacy, 'disk v2', 200)).toMatchObject({
      loadedMtime: 200,
      diskChangedSinceDraft: true,
      legacyDraftConflict: true,
    });
  });
});

describe('a file in Windows line endings', () => {
  it('is no edit and no change of the file to a draft kept in line feeds', () => {
    const loaded = resolveLoadedContent({ ...draft, content: 'a\nb', diskContent: 'a\r\nb' }, 'a\r\nb', 200);
    expect(loaded).toMatchObject({ content: 'a\nb', loadedText: 'a\r\nb', diskChangedSinceDraft: false });
  });
});
