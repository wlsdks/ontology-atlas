import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { draftStorageKey, readEditorDraft, writeEditorDraft, type VaultDoc } from '@/entities/docs-vault';
import en from '../../../../messages/en.json';
import { DocsVaultEditor } from '../ui/DocsVaultEditor';
import { useDocumentEditing } from './use-document-editing';
import { useFollowMovedDocument } from './use-follow-moved-document';
import { useHeldDocument } from './use-held-document';

const SCOPE = 'folder';
const words = en.vaultWidgets.editor;
const IN_FILE = 'in the file';
const TYPED = 'in the file, and mine';

const docOf = (slug: string, uid = 'one') => ({ slug, path: `${slug}.md`, title: 'Refund', mtime: 5, frontmatter: { uid }, tags: [], linksOut: [] }) as unknown as VaultDoc;

let folderHolds: (docs: VaultDoc[], options?: { isAppMoving?: boolean }) => void;
/** Address changes wait here until the test lets them through, as the router takes a moment. */
let addresses: { isHeld: boolean; waiting: string[]; arrive: () => void };
const savedAsNew = vi.fn(async (_slug: string, content: string) => content);

function Screen() {
  const [address, setAddress] = useState('refund');
  const [folder, setFolder] = useState({ docs: [docOf('refund')], isAppMoving: false });
  const [read, setRead] = useState(() => async (_slug: string) => IN_FILE);
  useEffect(() => {
    folderHolds = (docs, { isAppMoving = false } = {}) => act(() => {
      setFolder({ docs, isAppMoving });
      setRead(() => async (slug: string) => {
        if (!docs.some((doc) => doc.slug === slug)) throw new Error('no such file');
        return IN_FILE;
      });
    });
    addresses.arrive = () => act(() => {
      const last = addresses.waiting.at(-1);
      addresses.waiting = [];
      if (last !== undefined) setAddress(last);
    });
  }, []);
  const { doc, isGone, movedTo, stayBehind } = useHeldDocument({ vaultScope: SCOPE, address, found: folder.docs.find((one) => one.slug === address) ?? null, documents: folder.docs, isRead: true });
  const { editing, setEditing } = useDocumentEditing({ vaultScope: SCOPE, slug: doc?.slug ?? null, canEdit: true });
  useFollowMovedDocument({
    vaultScope: SCOPE,
    shown: doc?.slug ?? null,
    movedTo,
    isAppMoving: folder.isAppMoving,
    follow: (_from, to) => {
      if (addresses.isHeld) addresses.waiting.push(to);
      else setAddress(to);
    },
    onCannotFollow: stayBehind,
  });
  if (!doc) return <p>nothing open</p>;
  return <>
    <h1>{doc.slug}</h1>
    {editing
      ? <DocsVaultEditor key={doc.slug} vaultScope={SCOPE} doc={doc} getDocContent={read} onSave={async (_slug, content) => content} onSaveAsNew={isGone ? savedAsNew : null} onClose={() => setEditing(false)} />
      : <button type="button" onClick={() => setEditing(true)}>edit</button>}
  </>;
}

const field = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: words.textareaAriaLabel });

async function writing() {
  render(<IntlProvider locale="en" messages={en}><Screen /></IntlProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'edit' }));
  fireEvent.change(await field(), { target: { value: TYPED } });
}

const opens = async (slug: string, text: string) => {
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(slug));
  await waitFor(async () => expect(await field()).toHaveValue(text));
};

beforeEach(() => {
  window.localStorage.clear();
  addresses = { isHeld: false, waiting: [], arrive: () => {} };
  savedAsNew.mockClear();
});
afterEach(() => vi.restoreAllMocks());

it('goes to the new name with the words typed so far, and keeps none under the old one', async () => {
  await writing();
  folderHolds([docOf('ledger')]);
  await opens('ledger', TYPED);
  expect(readEditorDraft(SCOPE, 'refund')).toBeNull();
  expect(screen.queryByTestId('editor-conflict')).toBeNull();
});

it('keeps the caret where the person was writing, not where the editor last opened', async () => {
  await writing();
  (await field()).setSelectionRange(4, 4);
  folderHolds([docOf('ledger')]);
  await opens('ledger', TYPED);
  expect((await field()).selectionStart).toBe(4);
  (await field()).setSelectionRange(9, 9);
  folderHolds([docOf('receipts')]);
  await opens('receipts', TYPED);
  expect((await field()).selectionStart).toBe(9);
});

it('takes along what was typed while the address changed', async () => {
  await writing();
  addresses.isHeld = true;
  folderHolds([docOf('ledger')]);
  fireEvent.change(await field(), { target: { value: `${TYPED}, and more` } });
  addresses.arrive();
  await opens('ledger', `${TYPED}, and more`);
  expect(screen.queryByTestId('editor-conflict'), 'its own earlier words are not another text').toBeNull();
});

it('follows a second rename, or the way back, that came before the first was on screen', async () => {
  await writing();
  addresses.isHeld = true;
  folderHolds([docOf('ledger')]);
  folderHolds([docOf('receipts')]);
  addresses.arrive();
  await opens('receipts', TYPED);
  folderHolds([docOf('ledger')]);
  folderHolds([docOf('receipts')]);
  addresses.arrive();
  await opens('receipts', TYPED);
  for (const slug of ['refund', 'ledger']) expect(readEditorDraft(SCOPE, slug), slug).toBeNull();
});

it('puts words that waited under the new name aside, and drops neither text', async () => {
  writeEditorDraft(SCOPE, { slug: 'ledger', content: 'words of yesterday', diskContent: 'an older file', updatedAt: Date.now() + 60_000 });
  await writing();
  folderHolds([docOf('ledger')]);
  await opens('ledger', TYPED);
  fireEvent.click(screen.getByRole('button', { name: words.asideShow }));
  expect(await field()).toHaveValue('words of yesterday');
});

it('keeps the words in the open editor, to save as a new document, when the storage is full', async () => {
  await writing();
  window.localStorage.clear();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  folderHolds([docOf('ledger')]);
  expect(await screen.findByTestId('editor-gone')).toBeInTheDocument();
  expect(await field()).toHaveValue(TYPED);
  fireEvent.click(screen.getByRole('button', { name: words.gone.saveAsNew }));
  await waitFor(() => expect(savedAsNew).toHaveBeenCalledWith('refund', TYPED));
});

it('waits while the app moves the file itself, and follows if the address did not come', async () => {
  await writing();
  folderHolds([docOf('ledger')], { isAppMoving: true });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('refund');
  folderHolds([docOf('ledger')]);
  await opens('ledger', TYPED);
});

it('still shows the words when the file is deleted right after it was renamed', async () => {
  await writing();
  folderHolds([docOf('ledger')]);
  folderHolds([]);
  await opens('ledger', TYPED);
  expect(await screen.findByTestId('editor-gone')).toBeInTheDocument();
  expect(window.localStorage.getItem(draftStorageKey(SCOPE, 'refund'))).toBeNull();
});
