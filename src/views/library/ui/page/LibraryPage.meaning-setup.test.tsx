/** The model download is a transfer off this computer: only a press inside the dialog starts one. */
import { openLibrary, press, type LibraryOptions, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FIRST_RUN_SEEN_ENTRIES, MEANING_GUIDE_SEEN_KEY } from '@/shared/lib/preferences/first-run-seen';
import type { VectorStatus } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { VECTOR_SCRIPT } from '@/tests/helpers/library-bridge';

const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'wiki/architecture.md': '---\ntitle: Architecture\nstatus: draft\n---\n\n## Summary\n\nHow the launch is built.\n',
  'sources/architecture.docx': 'Architecture evidence\n',
};
const BUILTIN = { source: { kind: 'builtin' }, paused: false };

const line = () => screen.getByTestId('meaning-desk-line');

async function openDesk(options: LibraryOptions = {}) {
  const page = await openLibrary({ files: FILES, address: '/en/library/?tab=wiki', ...options });
  await waitFor(() => expect(line()).not.toHaveAttribute('data-state', 'pending'));
  return page;
}

const args = (page: LibraryPage, command: string) => page.bridge.named(command).map((call) => call.args);
const downloads = (page: LibraryPage) => args(page, 'vault_vectors_prepare').filter((call) => call.download === true);

async function emit(page: LibraryPage, status: VectorStatus, state: string) {
  page.bridge.vectors.emit(status);
  await waitFor(() => expect(line()).toHaveAttribute('data-state', state));
}

describe('Library search by meaning setup', () => {
  it('downloads nothing on Resume when the model is gone, and its Download again asks in the dialog first', async () => {
    const page = await openDesk({ vectors: { status: VECTOR_SCRIPT.stopped, modelReady: false }, vectorChoice: BUILTIN });
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'stopped'));
    press(screen.getByTestId('meaning-desk-resume'));
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'modelGone'));
    expect(args(page, 'vault_vectors_prepare')).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'builtin' }, download: false }]);
    press(within(line()).getByTestId('meaning-desk-downloadAgain'));
    expect(await screen.findByTestId('meaning-setup-primary')).toHaveTextContent('Download and prepare');
    expect(downloads(page)).toEqual([]);
    press(screen.getByTestId('meaning-setup-primary'));
    await waitFor(() => expect(downloads(page)).toHaveLength(1));
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'modelDownloading'));
  });

  it('says what a download stopped part way kept, and Continue the download asks in the dialog before it downloads', async () => {
    const page = await openDesk({ vectorChoice: BUILTIN });
    await emit(page, VECTOR_SCRIPT.downloading, 'modelDownloading');
    press(screen.getAllByTestId('meaning-desk-stop').at(-1)!);
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'modelDownloadPaused'));
    expect(screen.getByTestId('meaning-desk-sentence')).toHaveTextContent(/The model download stopped at 734 MB of 2\.3 GB\. What is downloaded is kept\./);
    press(screen.getByTestId('meaning-desk-continueDownload'));
    await screen.findByTestId('meaning-setup-primary');
    expect(downloads(page)).toEqual([]);
    press(screen.getByTestId('meaning-setup-primary'));
    await waitFor(() => expect(downloads(page)).toHaveLength(1));
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'modelDownloading'));
  });
});

const PROJECT = '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n';
const OFFER_FILES = { 'project.md': PROJECT, 'wiki/architecture.md': '---\ntitle: Architecture\nstatus: draft\n---\n\n## Summary\n\nHow the launch is built.\n' };
const prepares = (page: LibraryPage) => page.bridge.named('vault_vectors_prepare').map((call) => call.args);

/** A returning person in every other way: only the search-by-meaning offer has not been answered. */
async function openFirstDesk(options: LibraryOptions = {}) {
  const storage = Object.fromEntries(FIRST_RUN_SEEN_ENTRIES.filter(([key]) => key !== MEANING_GUIDE_SEEN_KEY));
  const page = await openLibrary({ files: OFFER_FILES, address: '/en/library/?tab=wiki', firstVisit: true, storage, ...options });
  await waitFor(() => expect(line()).toHaveAttribute('data-state', 'words'));
  return page;
}

describe('the offer to search by meaning', () => {
  it('leaves its sentence and prepares nothing on Not now, stays so after a return, and Escape from its dialog gives focus back', async () => {
    const page = await openFirstDesk();
    // A click alone: WebKit does not focus a pressed button.
    fireEvent.click(await screen.findByTestId('meaning-desk-setup'));
    await screen.findByTestId('meaning-model-choices');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('meaning-desk-setup')).toHaveFocus());

    press(screen.getByTestId('meaning-desk-later'));
    await waitFor(() => expect(screen.queryByTestId('meaning-desk-setup')).toBeNull());
    expect(screen.queryByTestId('meaning-desk-later')).toBeNull();
    page.leave();
    await page.visit();
    await waitFor(() => expect(line()).toHaveTextContent('Finds only passages with the same words.'));
    expect(screen.queryByTestId('meaning-desk-setup')).toBeNull();
    expect(prepares(page)).toEqual([]);
  });

  it('downloads only on the dialog’s own press, and the same line then counts the model', async () => {
    const page = await openFirstDesk();
    press(await screen.findByTestId('meaning-desk-setup'));
    expect(await screen.findByTestId('meaning-setup-primary')).toHaveTextContent('Download and prepare');
    expect(prepares(page)).toEqual([]);
    press(screen.getByTestId('meaning-setup-primary'));
    await waitFor(() => expect(prepares(page)).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'builtin' }, download: true }]));
    page.bridge.vectors.emit(VECTOR_SCRIPT.downloading);
    await waitFor(() => expect(screen.getByTestId('meaning-desk-amount')).toHaveTextContent('734 MB of 2.3 GB'));
    expect(screen.getByTestId('meaning-desk-bar')).toHaveAttribute('data-measure', 'bytes');
    expect(within(line()).getByTestId('meaning-desk-stop')).toBeInTheDocument();
  });
});
