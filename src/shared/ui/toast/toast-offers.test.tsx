import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import { afterEach, expect, it } from 'vitest';

import { ToastProvider, useOffersLeaveWith, useToast } from './toast';

function Shell({ folder }: { folder: string }) {
  useOffersLeaveWith(folder);
  return null;
}
const app = (folder: string) => <ToastProvider><Shell folder={folder} /></ToastProvider>;

afterEach(() => {
  act(() => void sonnerToast.dismiss());
  cleanup();
});

it('takes the offers of the folder that was left away, and keeps plain words and the next folder’s offers', async () => {
  const { rerender } = render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  act(() => {
    api.show('Saved in A', 'success', { label: 'Undo', onClick: () => {} });
    api.show('Read twelve files', 'info');
  });
  await screen.findByText('Saved in A');
  rerender(app('/b'));
  act(() => void api.show('Made folder B', 'success', { label: 'Undo', onClick: () => {} }));
  await waitFor(() => expect(screen.queryByText('Saved in A')).toBeNull());
  expect(screen.getByText('Read twelve files')).toBeTruthy();
  expect(screen.getByText('Made folder B')).toBeTruthy();
});
