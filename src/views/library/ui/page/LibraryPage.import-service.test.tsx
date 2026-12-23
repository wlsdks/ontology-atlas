import { openLibrary, press, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

const PROJECT = '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n';
const CONNECTORS = '.ontology-atlas/connectors.json';

type Phase = 'stage' | 'secret' | 'activate';

/**
 * The keychain and the connectors file as the app reaches them, with a save that can be held at one
 * phase or fail until `succeed()`. No OS keychain or service is called.
 */
function serviceSave(page: LibraryPage, options: { hold?: Phase; secretFailure?: boolean; activationFailure?: boolean } = {}) {
  const receipts = new Set<string>();
  const calls = { stage: 0, secret: 0, activate: 0 };
  let heldPhase = options.hold;
  let held: (() => void) | null = null;
  let failSecret = options.secretFailure === true;
  let failActivation = options.activationFailure === true;
  const pause = (phase: Phase) => (heldPhase === phase ? new Promise<void>((resolve) => { held = resolve; }) : Promise.resolve());
  const inner = page.bridge.invoke;
  page.bridge.invoke = async (command, args = {}) => {
    if (command === 'resolve_connector_runtimes') return [{ name: 'npx', path: '/test/runtime/npx' }];
    if (command === 'connector_secret_status') return { secretRef: args.secretRef, stored: receipts.has(String(args.secretRef)), last4: receipts.has(String(args.secretRef)) ? 'test' : null };
    if (command === 'connector_secret_set') {
      calls.secret += 1;
      await pause('secret');
      if (failSecret) throw new Error('test keychain save failed');
      receipts.add(String(args.secretRef));
      return { secretRef: args.secretRef, stored: true, last4: 'test' };
    }
    if ((command === 'write_vault_text_file' || command === 'create_vault_text_file') && String(args.relativePath).endsWith(CONNECTORS) && String(args.content ?? '') !== '') {
      const setup = (JSON.parse(String(args.content)) as { connectors?: ConnectorRecord[] }).connectors?.find((row) => row.origin?.startsWith('library-import:'));
      if (setup) {
        const phase = setup.enabled ? 'activate' : 'stage';
        calls[phase] += 1;
        await pause(phase);
        if (phase === 'activate' && failActivation) throw new Error('test activation save failed');
      }
    }
    return inner(command, args);
  };
  return {
    calls,
    release() { heldPhase = undefined; const finish = held; held = null; finish?.(); },
    succeed() { failSecret = false; failActivation = false; },
    rows: () => ((JSON.parse(page.bridge.text(CONNECTORS) ?? '{"connectors":[]}') as { connectors: ConnectorRecord[] }).connectors).filter((row) => row.origin === 'library-import:notion'),
  };
}

const notion = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>('[data-testid="library-import-service"][data-service="notion"]')!;

/** The Sources place's import door, the Notion tile and a typed token, ready to connect. */
async function openSetup(options: Parameters<typeof serviceSave>[1] = {}) {
  const page = await openLibrary({ files: { 'project.md': PROJECT, 'sources/base.pdf': '%PDF-1.7 base\n' }, address: '/en/library/?tab=sources' });
  const save = serviceSave(page, options);
  press(await screen.findByTestId('library-add-sources'));
  press(await screen.findByTestId('library-import-open'));
  const dialog = await screen.findByTestId('library-import-dialog');
  press(notion(dialog));
  fireEvent.change(await within(dialog).findByTestId('library-import-token'), { target: { value: 'fixture_value' } });
  await waitFor(() => expect(within(dialog).getByTestId('library-import-connect')).toBeEnabled());
  return { page, save, dialog };
}

describe('Library import from a service', () => {
  it.each([
    ['the empty stage', false, 'library-start-import'],
    ['the index', true, 'library-add-sources'],
  ])('keeps keyboard focus on its way through the dialog from %s', async (_from, populated, opener) => {
    await openLibrary({ files: { 'project.md': PROJECT, ...(populated ? { 'sources/base.pdf': '%PDF-1.7 base\n' } : {}) } });
    const door = await screen.findByTestId(opener);
    const openDialog = async () => {
      fireEvent.click(door);
      if (populated) fireEvent.click(await screen.findByTestId('library-import-open'));
    };
    // A pointer press that does not focus the door, as a WebView may leave it.
    (document.activeElement as HTMLElement | null)?.blur();
    await openDialog();
    const dialog = await screen.findByTestId('library-import-dialog');
    press(within(dialog).getByTestId('library-import-close'));
    await waitFor(() => expect(door).toHaveFocus());
    await openDialog();
    const tile = notion(await screen.findByTestId('library-import-dialog'));
    tile.focus();
    fireEvent.click(tile);
    await within(screen.getByTestId('library-import-dialog')).findByTestId('library-import-token');
    press(within(screen.getByTestId('library-import-dialog')).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(notion(screen.getByTestId('library-import-dialog'))).toHaveFocus());
    fireEvent.click(document.activeElement!);
    await within(screen.getByTestId('library-import-dialog')).findByTestId('library-import-token');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(door).toHaveFocus());
  });

  it('offers three doors on the empty stage and names services, asking for the token in the app', async () => {
    await openLibrary({ files: { 'project.md': PROJECT }, address: '/ko/library/', locale: 'ko' });
    await screen.findByTestId('library-start-add-files');
    expect(screen.getByTestId('library-start-find-documents')).toBeInTheDocument();
    press(screen.getByTestId('library-start-import'));
    const dialog = await screen.findByTestId('library-import-dialog');
    const tiles = within(dialog).getAllByTestId('library-import-service');
    expect(tiles.at(-1)).toHaveAttribute('data-service', 'other');
    press(notion(dialog));
    await waitFor(() => expect(within(dialog).getByTestId('library-import-step')).toHaveAttribute('data-step', 'connect'));
    expect(within(dialog).getByTestId('library-import-token')).toBeInTheDocument();
    expect(within(dialog).queryByTestId('library-import-connected')).toBeNull();
  });

  it('keeps a delayed save single, and closing stops its next step', async () => {
    const { save, dialog } = await openSetup({ hold: 'stage' });
    const connect = within(dialog).getByTestId('library-import-connect');
    connect.click();
    connect.click();
    await waitFor(() => expect(connect).toBeDisabled());
    expect(connect).toHaveAttribute('aria-busy', 'true');
    await waitFor(() => expect(save.calls.stage).toBe(1));
    press(within(dialog).getByTestId('library-import-close'));
    save.release();
    await waitFor(() => expect(save.rows()).toHaveLength(1));
    expect(save.calls.secret).toBe(0);
    await waitFor(() => expect(screen.queryByTestId('library-import-dialog')).toBeNull());
  });

  it('keeps the same disabled row after a credential failure, and the retry completes without the token in the file', async () => {
    const { page, save, dialog } = await openSetup({ secretFailure: true });
    press(within(dialog).getByTestId('library-import-connect'));
    await within(dialog).findByTestId('library-import-failed');
    expect(within(dialog).getByTestId('library-import-token')).toHaveValue('fixture_value');
    expect(within(dialog).queryByTestId('library-import-connected')).toBeNull();
    const [before] = save.rows();
    expect(before?.enabled).toBe(false);
    save.succeed();
    press(within(dialog).getByTestId('library-import-connect'));
    await waitFor(() => expect(within(dialog).getByTestId('library-import-what')).toHaveFocus());
    expect(page.bridge.text(CONNECTORS)).not.toContain('fixture_value');
    const rows = save.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(before!.id);
    expect(rows[0]!.enabled).toBe(true);
    expect(within(dialog).getByTestId('library-import-connected')).toHaveTextContent('has not been checked');
  });

  it('reuses the confirmed credential and setup when activation is retried', async () => {
    const { save, dialog } = await openSetup({ activationFailure: true });
    press(within(dialog).getByTestId('library-import-connect'));
    await within(dialog).findByTestId('library-import-failed');
    expect(within(dialog).queryByTestId('library-import-token')).toBeNull();
    save.succeed();
    press(within(dialog).getByTestId('library-import-connect'));
    await within(dialog).findByTestId('library-import-connected');
    expect(save.calls.secret).toBe(1);
  });
});
