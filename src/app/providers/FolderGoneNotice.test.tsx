import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { ToastProvider, useToast } from '@/shared/ui';
import { FolderGoneNotice } from './FolderGoneNotice';

it('says once that the open folder is gone, looks again on a press, and leaves when it is back', async () => {
  const vault: FixedVault = { folderGone: true, handle: { name: 'shop' } as FileSystemDirectoryHandle, refresh: vi.fn(async () => undefined), open: vi.fn(async () => undefined as never) };
  const notice = (now: FixedVault) => <IntlProvider locale="en" messages={en}><FixedLocalVault vault={now}><FolderGoneNotice /></FixedLocalVault></IntlProvider>;
  const { rerender } = render(notice(vault));
  expect(screen.getByRole('status')).toHaveTextContent('The folder shop is not there any more.');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Look again' })));
  expect(vault.refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('it is still not there');
  fireEvent.click(screen.getByRole('button', { name: 'Open another folder' }));
  expect(vault.open).toHaveBeenCalledTimes(1);
  rerender(notice({ ...vault, folderGone: false }));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('speaks alone: a save that failed for the same reason brings no notice beside it', async () => {
  const vault: FixedVault = { folderGone: true, handle: { name: 'shop' } as FileSystemDirectoryHandle };
  render(<IntlProvider locale="en" messages={en}><ToastProvider><FixedLocalVault vault={vault}><FolderGoneNotice /></FixedLocalVault></ToastProvider></IntlProvider>);
  const toast = renderHook(() => useToast()).result.current;
  act(() => {
    toast.show(en.failures['vault-path-missing'], 'error', undefined, { description: 'order.md' });
    toast.show('Copied', 'success');
  });
  expect(await screen.findByText('Copied')).toBeInTheDocument();
  expect(screen.queryByText(en.failures['vault-path-missing'])).toBeNull();
});
