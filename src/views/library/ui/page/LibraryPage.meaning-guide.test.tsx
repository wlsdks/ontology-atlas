import { openLibrary, press, type LibraryOptions, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIRST_RUN_SEEN_ENTRIES, MEANING_GUIDE_SEEN_KEY } from '@/shared/lib/preferences/first-run-seen';
import type { VectorFound } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { VECTOR_SCRIPT } from '@/tests/helpers/library-bridge';

const PROJECT = '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n';
const GUIDE_FILES = { 'project.md': PROJECT, 'wiki/architecture.md': '---\ntitle: Architecture\nstatus: draft\n---\n\n## Summary\n\nHow the launch is built.\n' };

const line = () => screen.getByTestId('meaning-desk-line');
const prepares = (page: LibraryPage) => page.bridge.named('vault_vectors_prepare').map((call) => call.args);

/** A returning person in every other way: only the search-by-meaning guide is still unseen. */
async function openFirstDesk(options: LibraryOptions = {}) {
  const storage = Object.fromEntries(FIRST_RUN_SEEN_ENTRIES.filter(([key]) => key !== MEANING_GUIDE_SEEN_KEY));
  const page = await openLibrary({ files: GUIDE_FILES, address: '/en/library/?tab=wiki', firstVisit: true, storage, ...options });
  await waitFor(() => expect(line()).toHaveAttribute('data-state', 'words'));
  return page;
}

afterEach(() => vi.restoreAllMocks());

describe('Library search by meaning guide', () => {
  it('plays the sample in place of the setup line on a first visit, and Not now keeps it away for good', async () => {
    const page = await openFirstDesk();
    expect(await screen.findByTestId('meaning-guide-card')).toBeInTheDocument();
    expect(screen.queryByTestId('meaning-desk-setup')).toBeNull();
    expect(screen.getByTestId('meaning-guide-preview').querySelectorAll('[inert]')).toHaveLength(1);
    press(screen.getByTestId('meaning-guide-later'));
    await waitFor(() => expect(screen.queryByTestId('meaning-guide-card')).toBeNull());
    expect(screen.getByTestId('meaning-desk-setup')).toBeInTheDocument();
    page.leave();
    await page.visit();
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'words'));
    expect(screen.queryByTestId('meaning-guide-card')).toBeNull();
    expect(prepares(page)).toEqual([]);
  });

  it('walks what happens, then the model, and only its primary press fetches', async () => {
    const page = await openFirstDesk();
    press(await screen.findByTestId('meaning-guide-start'));
    const steps = await screen.findByTestId('meaning-wizard-steps');
    expect(steps).toHaveAttribute('data-wizard-step', 'intro');
    expect(await screen.findByTestId('meaning-wizard-row-download')).toHaveTextContent('2.3 GB');
    expect(screen.getByTestId('meaning-wizard-row-read')).toHaveTextContent('2,000 Markdown files');
    expect(screen.queryByTestId('meaning-model-choices')).toBeNull();
    press(screen.getByTestId('meaning-wizard-next'));
    await waitFor(() => expect(steps).toHaveAttribute('data-wizard-step', 'choose'));
    await screen.findByTestId('meaning-model-choices');
    press(await screen.findByTestId('meaning-wizard-back'));
    await waitFor(() => expect(steps).toHaveAttribute('data-wizard-step', 'intro'));
    expect(prepares(page)).toEqual([]);

    press(await screen.findByTestId('meaning-wizard-next'));
    press(await screen.findByTestId('meaning-setup-primary'));
    await waitFor(() => expect(prepares(page)).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'builtin' }, download: true }]));
    page.bridge.vectors.emit(VECTOR_SCRIPT.downloading);
    await screen.findByTestId('meaning-run-stage');
    expect(screen.queryByTestId('meaning-guide-card')).toBeNull();
    expect(localStorage.getItem(MEANING_GUIDE_SEEN_KEY)).toBe('on');
  });

  it('keeps the guide for later when the walk closes before preparing', async () => {
    await openFirstDesk();
    press(await screen.findByTestId('meaning-guide-start'));
    await screen.findByTestId('meaning-wizard-intro');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('meaning-setup-dialog')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('meaning-guide-start')).toHaveFocus());
    expect(screen.getByTestId('meaning-guide-card')).toBeInTheDocument();
  });

  it('holds the sample still on the answered question under reduced motion', async () => {
    const motion = window.matchMedia;
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query.includes('prefers-reduced-motion: reduce') ? { ...motion(query), matches: true } : motion(query)));
    await openFirstDesk();
    const scene = await screen.findByTestId('meaning-guide-preview');
    expect(scene).toHaveAttribute('data-guide-scene', 'ask');
    expect(scene).toHaveTextContent('When a payment fails');
    expect(scene).toHaveTextContent('Similar meaning');
  });
});

// Lines: 1 heading, 2-5 refund lines, 6 blank, 7 heading, 8-9 exceptions.
const RETURNS = '# Returns\nRefund window is 15 days.\nRefund requests need the receipt.\nRefund fee is 3 percent.\nRefund goes to the card.\n\n## Exceptions\nOpened items cannot go back.\nThe fee is waived for defects.\n';
const RETURNS_PAGE = [
  '---', 'title: Returns', 'created_by: agent:fixture', 'compiled_at: 2026-09-20T00:00:00Z',
  'sources:', '  - sources/returns.md', 'status: draft', 'summary: Returns.', '---',
  '## Summary', 'Returns.', '## Facts',
  '- Refunds are paid to the card. [[src:sources/returns.md#l5]]',
  '- Refund requests need a receipt. [[src:sources/returns.md#l3]]',
  '- Opened items are excluded. [[src:sources/returns.md#l8]]',
  '## Open questions',
].join('\n');
const MODEL_GONE: VectorFound = { state: 'failed', failure: 'modelGone', hits: [], staleDropped: 0, filesReady: 0, filesTotal: 0, busy: false };

describe('Library search by meaning without its model', () => {
  it('keeps the word rows, says so on the line and in one sentence, and its one Download again asks in the dialog first', async () => {
    const page = await openLibrary({
      files: { 'project.md': PROJECT, 'sources/returns.md': RETURNS, 'sources/policy.md': '# Policy\nRefund approval takes two days.\nRefund disputes go to finance.\n', 'wiki/returns.md': RETURNS_PAGE },
      address: '/en/library/?tab=wiki',
      vectors: { status: VECTOR_SCRIPT.ready, found: MODEL_GONE },
      vectorChoice: { source: { kind: 'builtin' }, paused: false },
    });
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'ready'));
    const statusReads = page.bridge.named('vault_vectors_status').length;
    fireEvent.change(screen.getByTestId('question-desk-input'), { target: { value: 'When is a refund approved?' } });
    press(screen.getByTestId('question-desk-search'));
    await waitFor(() => expect(screen.getAllByTestId('question-desk-lead')).toHaveLength(3));
    expect(document.querySelectorAll('[data-lead-reason]')).toHaveLength(0);
    const notice = await screen.findByTestId('question-desk-meaning-notice');
    expect(notice).toHaveTextContent('The model is no longer on this computer, so these results match words only.');
    await waitFor(() => expect(line()).toHaveAttribute('data-state', 'modelGone'));
    expect(page.bridge.named('vault_vectors_status')).toHaveLength(statusReads + 1);
    expect(screen.getAllByRole('button', { name: 'Download again' })).toHaveLength(1);
    expect(within(notice).queryAllByRole('button')).toHaveLength(0);
    press(screen.getByTestId('meaning-desk-downloadAgain'));
    await screen.findByTestId('meaning-setup-dialog');
    await waitFor(() => expect(screen.getByTestId('meaning-setup-cancel')).toHaveFocus());
    expect(prepares(page)).toEqual([]);
    expect(await screen.findByTestId('meaning-setup-primary')).toHaveTextContent('Download and prepare');
    press(screen.getByTestId('meaning-setup-primary'));
    await waitFor(() => expect(prepares(page)).toEqual([{ rootPath: page.bridge.root, enabled: true, source: { kind: 'builtin' }, download: true }]));
  });
});
