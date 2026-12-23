import { describe, expect, it } from 'vitest';

import { bodyDraftOf, storedDraftOf, type BodyDraft } from './body-draft';
import type { EditorDraft } from './editor-draft';

const HEAD = '---\nkind: capability\ntitle: Refund\n---\n\n';
const file = { raw: `${HEAD}Pays money back.\n`, body: 'Pays money back.' };
/** Rust reads the body in the app; here the head is the text up to its closing line. */
const bodiesOf = async (texts: readonly string[]) => texts.map((text) => text.slice(text.indexOf('\n---\n') + 5).trim());
const draft = (stored: Pick<EditorDraft, 'content' | 'diskContent' | 'aside'>): EditorDraft => ({ slug: 'refund', updatedAt: 1, ...stored });

describe('a body draft', () => {
  it.each<[string, BodyDraft]>([
    ['words over the file', { text: 'Pays part of it back.', startedFrom: file.body, aside: null }],
    ['an emptied body', { text: '', startedFrom: file.body, aside: null }],
    ['words over an older file', { text: 'Mine.', startedFrom: 'What it said before.', aside: null }],
    ['two texts of the person', { text: 'Second.', startedFrom: file.body, aside: 'First.' }],
  ])('comes back as it was left: %s', async (_what, words) => {
    expect(await bodyDraftOf(draft(storedDraftOf(file, words)!), bodiesOf)).toEqual(words);
  });

  it('is the whole file for Documents, made from the text on disk', () => {
    expect(storedDraftOf(file, { text: 'New.', startedFrom: file.body, aside: null })).toEqual({ content: `${HEAD}New.\n`, diskContent: file.raw });
  });

  it('gives back the words put aside while the file was read', async () => {
    const words = { text: file.body, startedFrom: file.body, aside: 'Mine.' };
    expect(await bodyDraftOf(draft(storedDraftOf(file, words)!), bodiesOf)).toEqual({ text: 'Mine.', startedFrom: file.body, aside: null });
  });

  it('starts a body under a head that had none', async () => {
    const empty = { raw: `${HEAD.trimEnd()}\n`, body: '' };
    const stored = storedDraftOf(empty, { text: 'First line.', startedFrom: '', aside: null })!;
    expect(stored.content).toBe(`${HEAD}First line.\n`);
    expect(await bodyDraftOf(draft(stored), bodiesOf)).toMatchObject({ text: 'First line.', startedFrom: '' });
  });

  it('leaves a draft that changed the head to Documents', async () => {
    const changed = draft({ content: file.raw.replace('Refund', 'Refunds'), diskContent: file.raw });
    expect(await bodyDraftOf(changed, bodiesOf)).toBeNull();
  });

  it('refuses a body it cannot find at the end of the file', () => {
    expect(storedDraftOf({ raw: 'one\r\ntwo\r\n', body: 'one\ntwo' }, { text: 'x', startedFrom: 'one\ntwo', aside: null })).toBeNull();
  });
});
