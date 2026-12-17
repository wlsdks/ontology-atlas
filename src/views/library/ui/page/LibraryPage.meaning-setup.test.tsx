import { openLibrary, press, VECTOR_CHOICE_KEY, type LibraryOptions, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { VectorStatus } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { VECTOR_PROBE, VECTOR_SCRIPT } from '@/tests/helpers/library-bridge';

const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'wiki/architecture.md': '---\ntitle: Architecture\nstatus: draft\n---\n\n## Summary\n\nHow the launch is built.\n',
  'sources/architecture.docx': 'Architecture evidence\n',
};
const BUILTIN = { source: { kind: 'builtin' }, paused: false };
const PREPARING_MEASURED: VectorStatus = { ...VECTOR_SCRIPT.preparing, filesDone: 1240, passagesDone: 6020, currentPath: 'sources/field-notes/2026-04.md', passagesPerSecond: 11.9, vectorsBytes: 8_428_000 };
const ON_DISK = { ...VECTOR_PROBE, builtin: { ...VECTOR_PROBE.builtin, onDisk: true, modelBytes: 1_133_454_928 } };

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
  it('offers setup at rest and returns focus to the press when the dialog is dismissed', async () => {
    const page = await openDesk();
    expect(line()).toHaveAttribute('data-state', 'words');
    expect(line()).toHaveTextContent('Searching by words');
    const setup = screen.getByTestId('meaning-desk-setup');
    expect(setup).toHaveTextContent('Set up search by meaning');
    press(setup);
    await screen.findByTestId('meaning-setup-dialog');
    await waitFor(() => expect(screen.getByTestId('meaning-setup-cancel')).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('meaning-setup-dialog')).toBeNull());
    await waitFor(() => expect(setup).toHaveFocus());
    expect(args(page, 'vault_vectors_prepare')).toEqual([]);
  });

  it('closes on the primary press at once, stores the choice and shows the job it started', async () => {
    const page = await openDesk();
    press(screen.getByTestId('meaning-desk-setup'));
    const primary = await screen.findByTestId('meaning-setup-primary');
    await waitFor(() => expect(primary).toBeEnabled());
    press(primary);
    const dialog = screen.queryByTestId('meaning-setup-dialog');
    expect(dialog === null || dialog.closest('[inert]') !== null).toBe(true);
    await waitFor(() => expect(args(page, 'vault_vectors_prepare')).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'builtin' }, download: true }]));
    expect(JSON.parse(localStorage.getItem(VECTOR_CHOICE_KEY)!)).toEqual({ [page.bridge.root]: BUILTIN });
    await emit(page, VECTOR_SCRIPT.downloading, 'modelDownloading');
    expect(screen.getByTestId('meaning-run-stage')).toBeInTheDocument();
  });

  it('stops into Resume and stores the pause, which the next folder open reads and Resume clears with the stored source', async () => {
    const page = await openDesk({ vectors: { status: PREPARING_MEASURED }, vectorChoice: BUILTIN });
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'preparing'));
    press(screen.getByTestId('meaning-desk-stop'));
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'stopped'));
    expect(line()).toHaveTextContent('Stopped at 1,240 of 2,000 files. Search by meaning covers those files.');
    expect(args(page, 'vault_vectors_stop')).toHaveLength(1);
    const stored = JSON.parse(localStorage.getItem(VECTOR_CHOICE_KEY)!)[page.bridge.root];
    expect(stored).toEqual({ ...BUILTIN, paused: true });

    const reopened = await openDesk({ vectors: { status: PREPARING_MEASURED }, vectorChoice: stored });
    expect(args(reopened, 'vault_vectors_status')).toEqual([{ rootPath: reopened.bridge.root, enabled: true, source: { kind: 'builtin' }, paused: true }]);
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'stopped'));
    expect(args(reopened, 'vault_vectors_prepare')).toEqual([]);
    press(screen.getByTestId('meaning-desk-resume'));
    await waitFor(() => expect(args(reopened, 'vault_vectors_prepare')).toEqual([{ rootPath: reopened.bridge.root, enabled: true, source: { kind: 'builtin' }, download: false }]));
    expect(JSON.parse(localStorage.getItem(VECTOR_CHOICE_KEY)!)[reopened.bridge.root].paused).toBe(false);
  });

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

  it('shows the running job after a route away and back, without a second prepare', async () => {
    const page = await openDesk();
    press(screen.getByTestId('meaning-desk-setup'));
    press(await screen.findByTestId('meaning-setup-primary'));
    await emit(page, VECTOR_SCRIPT.preparing, 'preparing');
    await page.away();
    page.bridge.vectors.emit(PREPARING_MEASURED);
    await page.back();
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'preparing'));
    expect(line()).toHaveTextContent('1,240 of 2,000 files');
    expect(args(page, 'vault_vectors_prepare')).toHaveLength(1);
  });

  it('tells the app the stored choice once when the folder opens, and no choice when none is stored', async () => {
    const withChoice = await openDesk({ vectorChoice: BUILTIN });
    expect(args(withChoice, 'vault_vectors_status')).toEqual([{ rootPath: withChoice.bridge.root, enabled: true, source: { kind: 'builtin' }, paused: false }]);
    const without = await openDesk();
    expect(args(without, 'vault_vectors_status').filter((call) => call.source != null)).toEqual([]);
  });

  it('names the folder model on the desk line, and its dialog switches, deletes and shows its folder', async () => {
    const page = await openDesk({ vectors: { status: VECTOR_SCRIPT.ready, probe: ON_DISK }, vectorChoice: BUILTIN });
    const model = await screen.findByTestId('meaning-desk-model');
    expect(model).toHaveTextContent('Model: bge-m3');
    press(model);
    const builtin = await screen.findByTestId('meaning-model-choice-builtin');
    await waitFor(() => expect(builtin).toHaveTextContent('In use'));
    await screen.findByTestId('meaning-model-in-use');
    expect(screen.queryByTestId('meaning-setup-primary')).toBeNull();
    expect(screen.getByTestId('meaning-setup-fact-kept')).toHaveTextContent('1.1 GB on this computer');
    expect(screen.getByTestId('meaning-setup-fact-where')).toHaveTextContent('models/bge-m3');
    press(screen.getByTestId('meaning-model-show-folder'));
    await waitFor(() => expect(args(page, 'vault_vectors_reveal_model')).toHaveLength(1));

    press(screen.getByTestId('meaning-model-choice-runner:bge-m3:latest'));
    expect(await screen.findByTestId('meaning-model-switch-note')).toHaveTextContent('prepares this folder’s 2,000 files again');
    expect(screen.getByTestId('meaning-setup-primary')).toHaveTextContent('Prepare 2,000 files');
    press(builtin);
    press(await screen.findByTestId('meaning-model-delete'));
    await waitFor(() => expect(args(page, 'vault_vectors_delete_model')).toHaveLength(1));
    expect(await screen.findByTestId('meaning-model-notice')).toHaveTextContent('Deleted the model and freed 1.1 GB.');
    await waitFor(() => expect(builtin).toHaveTextContent('Download to use'));
    expect(screen.queryByTestId('meaning-model-in-use')).toBeNull();
    expect(screen.getByTestId('meaning-setup-primary')).toHaveTextContent('Download and prepare');
    expect(args(page, 'vault_vectors_prepare')).toEqual([]);
  });

  it('switches a ready folder to an Ollama model and keeps the switch on the chip', async () => {
    const page = await openDesk({ vectors: { status: VECTOR_SCRIPT.ready, probe: ON_DISK }, vectorChoice: BUILTIN });
    press(await screen.findByTestId('meaning-desk-model'));
    press(await screen.findByTestId('meaning-model-choice-runner:bge-m3:latest'));
    press(await screen.findByTestId('meaning-setup-primary'));
    await waitFor(() => expect(screen.queryByTestId('meaning-setup-dialog')).toBeNull());
    expect(args(page, 'vault_vectors_prepare')).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'runner', baseUrl: 'http://localhost:11434', model: 'bge-m3:latest' }, download: false }]);
    await waitFor(() => expect(screen.getByTestId('meaning-desk-model')).toHaveTextContent('Model: bge-m3:latest'));
  });

  it('says what is ready when a first preparation finishes in view, and Ask a question hands over to the field', async () => {
    const page = await openDesk({ vectorChoice: BUILTIN });
    await emit(page, VECTOR_SCRIPT.preparing, 'preparing');
    await waitFor(() => expect(screen.getByTestId('meaning-run-stage')).toHaveAttribute('data-stage-step', 'read'));
    await emit(page, VECTOR_SCRIPT.ready, 'ready');
    expect(await screen.findByTestId('meaning-stage-done')).toHaveTextContent('Search by meaning is ready · 9,800 passages in 2,000 files now carry their meaning. Ask in your own words.');
    expect(screen.getByTestId('meaning-stage-steps').querySelectorAll('[data-step-state="done"]')).toHaveLength(3);
    press(screen.getByTestId('meaning-stage-ask'));
    await waitFor(() => expect(screen.getByTestId('question-desk-input')).toHaveFocus());
    await waitFor(() => expect(screen.queryByTestId('meaning-run-stage')).toBeNull());
    expect(screen.getByTestId('meaning-desk-sentence')).toHaveTextContent('Searching by words and by meaning');
  });
});
