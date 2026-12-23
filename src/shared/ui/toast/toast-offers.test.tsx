import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import { afterEach, expect, it } from 'vitest';

import { ToastProvider, useOffersLeaveWith, useSaidElsewhere, useToast } from './toast';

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

it('withdraws a named offer from anywhere, and lets the next one take its place', async () => {
  render(app('/a'));
  const undo = { label: 'Undo', onClick: () => {} };
  const recorded = renderHook(() => useToast()).result.current;
  act(() => {
    recorded.show('Recorded 14', 'success', undo, { offer: 'value-recorded' });
    recorded.show('Recorded 12', 'success', undo, { offer: 'value-recorded' });
    recorded.show('Saved in A', 'success', undo);
  });
  await screen.findByText('Recorded 12');
  expect(screen.queryByText('Recorded 14')).toBeNull();
  const elsewhere = renderHook(() => useToast()).result.current;
  act(() => elsewhere.dismiss('value-recorded'));
  await waitFor(() => expect(screen.queryByText('Recorded 12')).toBeNull());
  expect(screen.getByText('Saved in A')).toBeTruthy();
});

it('leaves a sentence to the notice that stands, and says it again once that is gone', async () => {
  const Notice = ({ says }: { says: string | null }) => {
    useSaidElsewhere(says);
    return null;
  };
  const shell = (says: string | null) => <ToastProvider><Notice says={says} /></ToastProvider>;
  const { rerender } = render(shell(null));
  const api = renderHook(() => useToast()).result.current;
  act(() => void api.show('The folder is gone', 'error'));
  await screen.findByText('The folder is gone');
  rerender(shell('The folder is gone'));
  await waitFor(() => expect(screen.queryByText('The folder is gone')).toBeNull());
  act(() => {
    api.show('The folder is gone', 'error', undefined, { description: 'order.md' });
    api.show('Not saved', 'error', undefined, { description: 'The folder is gone' });
  });
  expect(await screen.findByText('Not saved')).toBeTruthy();
  expect(screen.queryByText('The folder is gone')).toBeNull();
  rerender(shell(null));
  act(() => void api.show('The folder is gone', 'error', undefined, { description: 'order.md' }));
  expect(await screen.findByText('The folder is gone')).toBeTruthy();
});

it.each([
  ['it was dismissed', (api: ReturnType<typeof useToast>, id: string) => api.dismiss(id)],
  ['every notice was dismissed', (api: ReturnType<typeof useToast>) => api.dismiss()],
  ['its Close was pressed', () => fireEvent.click(screen.getByRole('button', { name: 'Close notification' }))],
  ['its action was pressed', () => fireEvent.click(screen.getByRole('button', { name: 'Undo' }))],
])('shows a notice said again while the last one is leaving because %s', async (_why, leave) => {
  render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  const say = () => api.show('Marked as decided', 'success', { label: 'Undo', onClick: () => {} });
  let id = '';
  act(() => void (id = say()));
  await screen.findByText('Marked as decided');
  act(() => void leave(api, id));
  // The box is on its way out: past the frame that starts it, before it is gone.
  await act(() => new Promise((resolve) => void setTimeout(resolve, 60)));
  act(() => void say());
  await act(() => new Promise((resolve) => void setTimeout(resolve, 500)));
  expect(screen.getAllByText('Marked as decided')).toHaveLength(1);
});
