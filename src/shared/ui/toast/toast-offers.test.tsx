import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { pressNewestUndo, ToastProvider, useOffersLeaveWith, useSaidElsewhere, useToast } from './toast';

function Shell({ folder }: { folder: string }) {
  useOffersLeaveWith(folder);
  return null;
}
const app = (folder: string) => <ToastProvider><Shell folder={folder} /></ToastProvider>;

afterEach(() => {
  const { current: api } = renderHook(() => useToast()).result;
  act(() => api.dismiss());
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
  const last = (await screen.findByText('Marked as decided')).closest<HTMLElement>('[data-sonner-toast]')!;
  act(() => void leave(api, id));
  await waitFor(() => expect(last.dataset.removed).toBe('true'));
  act(() => void say());
  await waitFor(() => expect(last.isConnected).toBe(false));
  expect(await screen.findByText('Marked as decided')).toBeTruthy();
});

it('says news nobody asked for only once no Undo stands, and drops what it held for the folder that was left', async () => {
  const { rerender } = render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  const undo = { label: 'Undo', onClick: () => {} };
  act(() => {
    api.show('Renamed', 'success', undo, { offer: 'document:a' });
    api.show('Changed outside: B', 'info', { label: 'Open', onClick: () => {} }, { offer: 'document:b', waits: true });
  });
  await screen.findByText('Renamed');
  expect(screen.queryByText('Changed outside: B')).toBeNull();
  act(() => api.dismiss('document:a'));
  expect(await screen.findByText('Changed outside: B')).toBeTruthy();

  act(() => {
    api.show('Renamed again', 'success', undo, { offer: 'document:a' });
    api.show('Changed outside: C', 'info', undefined, { offer: 'document:c', waits: true });
  });
  await screen.findByText('Renamed again');
  rerender(app('/b'));
  await waitFor(() => expect(screen.queryByText('Renamed again')).toBeNull());
  expect(screen.queryByText('Changed outside: C')).toBeNull();
});

it('leaves nothing of what a box said before in what it says now', async () => {
  render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  act(() => void api.show('Not saved', 'error', { label: 'Again', onClick: () => {} }, { offer: 'document:a', description: 'a.md' }));
  await screen.findByText('a.md');
  act(() => void api.show('Saved', 'success', undefined, { offer: 'document:a' }));
  await screen.findByText('Saved');
  expect(screen.queryByText('Not saved')).toBeNull();
  expect(screen.queryByText('a.md')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Again' })).toBeNull();
});

it('presses the newest Undo from the keyboard once, also when its notice was closed, and none that was withdrawn or left with its folder', async () => {
  const { rerender } = render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  const [older, newer] = [vi.fn(), vi.fn()];
  const offer = (name: string, press: () => void) => act(() => void api.show(name, 'success', { label: 'Undo', onClick: press, undoes: true }, { offer: name }));
  offer('Renamed', older);
  offer('Reviewed', newer);
  act(() => void api.show('Opened', 'info', { label: 'Open', onClick: () => {} }));
  const box = (await screen.findByText('Reviewed')).closest('li')!;
  fireEvent.click(within(box).getByRole('button', { name: 'Close notification' }));
  act(() => void expect(pressNewestUndo()).toBe(true));
  expect(newer).toHaveBeenCalledOnce();
  expect(older).not.toHaveBeenCalled();
  expect(pressNewestUndo()).toBe(false);

  offer('Withdrawn', older);
  act(() => api.dismiss('Withdrawn'));
  expect(pressNewestUndo()).toBe(false);

  offer('Of the folder left', older);
  await screen.findByText('Of the folder left');
  rerender(app('/b'));
  await waitFor(() => expect(screen.queryByText('Of the folder left')).toBeNull());
  expect(pressNewestUndo()).toBe(false);
  expect(older).not.toHaveBeenCalled();
});

it('presses no Undo that was withdrawn after its notice had gone', async () => {
  render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  const undo = vi.fn();
  act(() => void api.show('Reviewed', 'success', { label: 'Undo', onClick: undo, undoes: true }, { offer: 'review:a' }));
  const box = (await screen.findByText('Reviewed')).closest('li')!;
  fireEvent.click(within(box).getByRole('button', { name: 'Close notification' }));
  await waitFor(() => expect(screen.queryByText('Reviewed')).toBeNull());
  act(() => api.dismiss('review:a'));
  expect(pressNewestUndo()).toBe(false);
  expect(undo).not.toHaveBeenCalled();
});

it('says the news that waited when the notice before it stops offering anything', async () => {
  render(app('/a'));
  const api = renderHook(() => useToast()).result.current;
  act(() => {
    api.show('Saved', 'success', { label: 'Undo', onClick: () => {} }, { offer: 'document:a' });
    api.show('Changed outside: B', 'info', undefined, { offer: 'document:b', waits: true });
  });
  await screen.findByText('Saved');
  act(() => void api.show('Not saved', 'error', undefined, { offer: 'document:a' }));
  expect(await screen.findByText('Changed outside: B')).toBeTruthy();
  expect(screen.getByText('Not saved')).toBeTruthy();
});
