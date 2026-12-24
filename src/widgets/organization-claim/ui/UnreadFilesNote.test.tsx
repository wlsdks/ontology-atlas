import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', async (original) => ({ ...(await original<object>()), nativeOrganizationOverview: read }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, search }: { children: string; search: { slug: string } }) => <a href={`/docs?slug=${search.slug}`}>{children}</a> }));

import { FolderUnreadFilesNote } from './UnreadFilesNote';

const note = () => render(<IntlProvider locale="en" messages={en}><FolderUnreadFilesNote rootPath="/acme" folderStamp={1} /></IntlProvider>);
const unreadable = (name: string) => ({ where: `organization/roles/${name}`, code: 'unreadable', detail: '' });

it('names three files that could not be read, each opening as a document, and counts the rest', async () => {
  read.mockResolvedValue({ problems: ['a', 'b', 'c', 'd'].map(unreadable) });
  note();
  const said = await screen.findByTestId('organization-unread-files');
  expect(said.textContent).toBe('4 files could not be read, so what they say is missing here:a.mdb.mdc.mdand 1 more');
  expect(screen.getByRole('link', { name: 'a.md' }).getAttribute('href')).toBe('/docs?slug=organization/roles/a');
});

it('says nothing when only a claim is set aside', async () => {
  read.mockResolvedValue({ problems: [{ where: 'organization/roles/a claim 1', code: 'quote-missing', detail: '' }] });
  note();
  await vi.waitFor(() => expect(read).toHaveBeenCalled());
  // The answer is drawn in the update after the read.
  await act(async () => {});
  expect(screen.queryByTestId('organization-unread-files')).toBeNull();
});
