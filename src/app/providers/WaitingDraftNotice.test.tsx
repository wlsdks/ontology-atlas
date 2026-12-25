import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import { documentDraftScope, draftStorageKey, holdEditorText } from '@/entities/docs-vault';
import { ToastProvider } from '@/shared/ui';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { WaitingDraftNotice } from './WaitingDraftNotice';

const router = vi.hoisted(() => ({ navigate: vi.fn(async () => undefined), latestLocation: { search: {} as Record<string, string> } }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => router.navigate,
  useRouter: () => router,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  folderPathOnDisk: ({ name }: { name: string }) => `/work/${name}`,
}));

const folder = (name: string): FixedVault => ({
  status: 'loaded',
  handle: { name } as FileSystemDirectoryHandle,
  manifest: { docs: [{ slug: 'domains/refund', title: 'Refund work', frontmatter: { display_en: 'Refund' } }, { slug: 'domains/order', title: 'Order', frontmatter: {} }] } as never,
});
const keep = (name: string, slug: string) => localStorage.setItem(draftStorageKey(documentDraftScope(`/work/${name}`), slug), '{}');
const page = (vault: FixedVault) => (
  <IntlProvider locale="en" messages={en}><ToastProvider><FixedLocalVault vault={vault}><WaitingDraftNotice /></FixedLocalVault></ToastProvider></IntlProvider>
);

beforeEach(() => {
  localStorage.clear();
  router.navigate.mockClear();
  router.latestLocation.search = {};
});

// The page keeps one list of notices, so one still leaving would stand in the next test.
afterEach(async () => {
  act(() => void toast.dismiss());
  await waitFor(() => expect(screen.queryByText(/Unsaved writing/)).toBeNull());
});

it('names the document with words never saved, once a folder, and leads to it', async () => {
  keep('shop', 'domains/refund');
  keep('other', 'domains/order');
  const { rerender } = render(page({ status: 'loading' }));
  expect(screen.queryByText(/Unsaved writing/)).toBeNull();
  rerender(page(folder('shop')));
  await screen.findByText('Unsaved writing: Refund');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Go on writing' })));
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { slug: 'domains/refund' } }));
  rerender(page(folder('shop')));
  await waitFor(() => expect(screen.queryByText('Unsaved writing: Refund')).toBeNull());
});

it('names a document whose file is gone by the name its words kept, and leads to them', async () => {
  localStorage.setItem(draftStorageKey(documentDraftScope('/work/theirs'), 'wiki/deleted'), JSON.stringify({ slug: 'wiki/deleted', title: 'Deleted page', content: 'mine', diskContent: 'file', updatedAt: 1 }));
  render(page(folder('theirs')));
  await screen.findByText('Unsaved writing: Deleted page');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Go on writing' })));
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { tab: 'wiki', page: 'wiki/deleted' } }));
});

it('says nothing on the document itself', async () => {
  keep('mine', 'domains/refund');
  router.latestLocation.search = { slug: 'domains/refund' };
  render(page(folder('mine')));
  await act(async () => undefined);
  expect(screen.queryByText(/Unsaved writing/)).toBeNull();
});

it('says nothing on the page of the Wiki itself', async () => {
  localStorage.setItem(draftStorageKey(documentDraftScope('/work/wiki'), 'wiki/deleted'), JSON.stringify({ slug: 'wiki/deleted', title: 'Deleted page', content: 'mine', diskContent: 'file', updatedAt: 1 }));
  router.latestLocation.search = { tab: 'wiki', page: 'wiki/deleted' };
  render(page(folder('wiki')));
  await act(async () => undefined);
  expect(screen.queryByText(/Unsaved writing/)).toBeNull();
});

it('goes as soon as the words are on screen, by whatever door', async () => {
  keep('door', 'domains/refund');
  render(page(folder('door')));
  await screen.findByText('Unsaved writing: Refund');
  let letGo = () => {};
  act(() => void (letGo = holdEditorText(documentDraftScope('/work/door'), 'domains/order')));
  expect(screen.getByText('Unsaved writing: Refund')).toBeVisible();
  act(() => letGo());
  act(() => void (letGo = holdEditorText(documentDraftScope('/work/door'), 'domains/refund')));
  await waitFor(() => expect(screen.queryByText('Unsaved writing: Refund')).toBeNull());
  act(() => letGo());
});
