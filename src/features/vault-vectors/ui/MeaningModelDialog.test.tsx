import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import { MeaningModelDialog } from './MeaningModelDialog';

const probe = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  probeVectors: probe,
}));

const mount = () =>
  render(
    <IntlProvider locale="en" messages={messages} timeZone="UTC">
      <MeaningModelDialog open rootPath="/folder" onClose={() => undefined} />
    </IntlProvider>,
  );

describe('MeaningModelDialog, when the folder cannot be read', () => {
  beforeEach(() => {
    probe.mockReset().mockRejectedValue(new Error('refused'));
  });

  it('claims no count of files and offers the read again', async () => {
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent("Atlas could not read this folder's files.");
    expect(screen.getByTestId('meaning-setup-lead')).not.toHaveTextContent('Markdown');
    expect(screen.queryByTestId('meaning-model-choices')).toBeNull();

    fireEvent.click(screen.getByTestId('meaning-setup-retry'));
    expect(screen.getByTestId('meaning-setup-retry')).toHaveTextContent('Reading…');
    await waitFor(() => expect(screen.getByTestId('meaning-setup-retry')).toHaveTextContent('Try again'));
    expect(probe).toHaveBeenCalledTimes(2);
  });
});
