import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import { EmptyDocuments } from './EmptyDocuments';

const view = (write: Parameters<typeof EmptyDocuments>[0]['write']) => (
  <IntlProvider locale="en" messages={en}><EmptyDocuments write={write} /></IntlProvider>
);

describe('a folder without a document', () => {
  it('offers the first document, with the starter documents as the quieter way', () => {
    const onCreate = vi.fn();
    render(view({ onCreate, onStarter: vi.fn() }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('No documents here yet');
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['New document', 'Make starter documents']);
    fireEvent.click(screen.getByRole('button', { name: 'New document' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('says the starter documents were not finished, and tries again on the same line', async () => {
    const onStarter = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce({});
    render(view({ onCreate: vi.fn(), onStarter }));
    fireEvent.click(screen.getByTestId('docs-empty-starter'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Starter documents could not be finished');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Make starter documents' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is the title alone where the folder takes no write', () => {
    render(view(null));
    expect(screen.getByTestId('docs-empty-folder')).toHaveTextContent(/^No documents here yet$/);
  });
});
