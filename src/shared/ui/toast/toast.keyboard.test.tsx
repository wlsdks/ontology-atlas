import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { toast } from 'sonner';

import { ToastProvider, useToast, type ToastApi } from './toast';

afterEach(() => toast.dismiss());

describe('notification keyboard ownership', () => {
  it('leaves Enter on a file control and focuses notifications only for Alt+T', async () => {
    render(<ToastProvider><button type="button">Open changed file</button></ToastProvider>);
    act(() => { toast.info('Folder changed'); });
    await screen.findByText('Folder changed');
    const control = screen.getByRole('button', { name: 'Open changed file' });
    control.focus();
    fireEvent.keyDown(control, { key: 'Enter', code: 'Enter' });
    expect(control).toHaveFocus();
    fireEvent.keyDown(control, { key: 't', code: 'KeyT', altKey: true });
    expect(document.querySelector('[data-sonner-toaster]')).toHaveFocus();
  });

  it('leaves the focus where the action put it, not where it was before the toast was pressed', async () => {
    let api!: ToastApi;
    const Page = () => {
      api = useToast();
      return <><button type="button">Old row</button><button type="button">Restored row</button></>;
    };
    render(<ToastProvider><Page /></ToastProvider>);
    const [old, restored] = [screen.getByRole('button', { name: 'Old row' }), screen.getByRole('button', { name: 'Restored row' })];
    act(() => old.focus());
    act(() => void api.show('Discarded', 'success', { label: 'Undo', onClick: () => restored.focus() }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    act(() => undo.focus());
    fireEvent.click(undo);
    expect(restored).toHaveFocus();
  });
});
