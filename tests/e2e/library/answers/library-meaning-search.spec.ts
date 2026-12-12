import { expect, test, type Page } from '@playwright/test';
import type { VectorFound } from '../../../../src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { seedFirstRunSeen } from '../../first-run-seed';
import {
  installLibraryWorkHarness,
  LIBRARY_VECTOR_SCRIPT,
  type LibraryVectorsScript,
  type LibraryWorkHarness,
} from '../../library-work-harness';

const VAULT_ROOT = '/Users/probe/Ontology Atlas/launch';
const CHOICE_KEY = 'ontology-atlas:vault-vectors:v1';
const BUILTIN = { source: { kind: 'builtin' }, paused: false };

// Lines: 1 heading, 2-5 refund lines, 6 blank, 7 heading, 8-9 exceptions.
const returns = '# Returns\nRefund window is 15 days.\nRefund requests need the receipt.\nRefund fee is 3 percent.\nRefund goes to the card.\n\n## Exceptions\nOpened items cannot go back.\nThe fee is waived for defects.\n';
const policy = '# Policy\nRefund approval takes two days.\nRefund disputes go to finance.\n';
const page = [
  '---', 'title: Returns', 'created_by: agent:fixture', 'compiled_at: 2026-09-20T00:00:00Z',
  'sources:', '  - sources/returns.md', 'status: draft', 'summary: Returns.', '---',
  '## Summary', 'Returns.', '## Facts',
  '- Refunds are paid to the card. [[src:sources/returns.md#l5]]',
  '- Refund requests need a receipt. [[src:sources/returns.md#l3]]',
  '- Opened items are excluded. [[src:sources/returns.md#l8]]',
  '## Open questions',
].join('\n');
const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Returns\nslug: returns\n---\n',
  'sources/returns.md': returns,
  'sources/policy.md': policy,
  'wiki/returns.md': page,
};

/*
 * Which row a passage found by meaning becomes and its reason are proven in
 * `src/features/library/lib/questions/question-desk.test.ts`; a runner that did not answer held for
 * the line in `search-failure.test.ts`; warming once per folder in `use-vector-search.warm.test.ts`;
 * the coverage popover in `LibraryQuestionDesk.test.tsx`. These walks keep the two doors into setup
 * and the field's one top edge.
 */
const found = (fields: Partial<VectorFound>): VectorFound => ({
  state: 'ok', failure: null, hits: [], staleDropped: 0, filesReady: 1240, filesTotal: 2000, busy: false, ...fields,
});

async function openDesk(page: Page, vectors: LibraryVectorsScript = {}, choice?: object): Promise<LibraryWorkHarness> {
  await page.setViewportSize({ width: 1512, height: 901 });
  await seedFirstRunSeen(page);
  if (choice) {
    await page.addInitScript(([key, value]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    }, [CHOICE_KEY, JSON.stringify({ [VAULT_ROOT]: choice })]);
  }
  const harness = await installLibraryWorkHarness(page, { files: FILES, vectors });
  await page.goto('/en/');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByRole('heading', { name: 'Map', exact: true })).toBeVisible();
  await page.goto('/en/library/?tab=wiki&guides=off');
  await expect(page.getByTestId('meaning-desk-line')).not.toHaveAttribute('data-state', 'pending');
  return harness;
}

async function ask(page: Page, question: string) {
  await page.getByTestId('question-desk-input').fill(question);
  await page.getByTestId('question-desk-input').press('Enter');
  await expect(page.getByTestId('question-desk-results')).toBeVisible();
}

const callsOf = async (harness: LibraryWorkHarness, page: Page, command: string) =>
  (await harness.snapshot(page)).calls.filter((call) => call.method === command);
const rows = (page: Page) => page.getByTestId('question-desk-lead');

test('when the model is gone the word rows stand, the line and one sentence say so, and the one Download again asks in the dialog first', async ({ page }) => {
  const harness = await openDesk(page, {
    status: LIBRARY_VECTOR_SCRIPT.ready,
    found: found({ state: 'failed', failure: 'modelGone', filesReady: 0, filesTotal: 0 }),
  }, BUILTIN);
  const statusReads = (await callsOf(harness, page, 'vault_vectors_status')).length;
  await ask(page, 'When is a refund approved?');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('[data-lead-reason]')).toHaveCount(0);
  const notice = page.getByTestId('question-desk-meaning-notice');
  await expect(notice).toHaveText('The model is no longer on this computer, so these results match words only.');
  // The search's failure is read back into the folder's status, so the line above says the same.
  await expect(page.getByTestId('meaning-desk-line')).toHaveAttribute('data-state', 'modelGone');
  expect(await callsOf(harness, page, 'vault_vectors_status')).toHaveLength(statusReads + 1);
  // The notice is the sentence alone; the line above carries the state and its one press.
  await expect(page.getByRole('button', { name: 'Download again' })).toHaveCount(1);
  await expect(notice.getByRole('button')).toHaveCount(0);
  await page.getByTestId('meaning-desk-downloadAgain').click();
  await expect(page.getByTestId('meaning-setup-dialog')).toBeVisible();
  await expect(page.getByTestId('meaning-setup-cancel')).toBeFocused();
  expect(await callsOf(harness, page, 'vault_vectors_prepare')).toEqual([]);
  await expect(page.getByTestId('meaning-setup-primary')).toHaveText('Download and prepare');
  await page.getByTestId('meaning-setup-primary').click();
  await expect.poll(async () => (await callsOf(harness, page, 'vault_vectors_prepare')).map((call) => call.params))
    .toEqual([{ rootPath: VAULT_ROOT, enabled: true, source: { kind: 'builtin' }, download: true }]);
});
