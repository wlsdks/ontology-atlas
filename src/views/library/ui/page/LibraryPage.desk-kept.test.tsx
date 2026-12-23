import { openLibrary, pathsUnder, press, prompted } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { digest, wiki } from '@/tests/e2e/library/answers/library-question-desk-harness';

const SOURCE_PATH = 'sources/refund-handling.md';
const SOURCE = '# Refund handling\nRefund approval queues a stock restoration job.\n';
const QUESTION = 'When does refund approval restore stock?';
const REPORT = '## Answer\nOnce the queued job runs [[src:sources/refund-handling.md#l2]].\n## Source-backed evidence\n- Approval queues a job. [[src:sources/refund-handling.md#l2]]\n## Disagreements or changed claims\nNone.\n## Unknowns and search limits\nNone.';

const open = () => openLibrary({
  address: '/en/library/?tab=wiki',
  files: {
    'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n',
    [SOURCE_PATH]: SOURCE,
    'wiki/refund-overview.md': wiki('Refund overview', SOURCE_PATH, digest(SOURCE), 'Refund approval queues a stock restoration job.'),
  },
});

/** What the question desk still holds after a look at another screen. */
describe('Library question desk across a move inside the app', () => {
  it('does not offer to file a report again that was filed while the person was elsewhere', async () => {
    const page = await open();
    fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: QUESTION } });
    press(screen.getByTestId('question-desk-search'));
    press(await screen.findByTestId('question-desk-summarize'));
    await prompted(page.bridge);
    page.bridge.agent.answer(REPORT);
    press(await screen.findByTestId('question-desk-file-report'));
    await page.away();
    await waitFor(() => expect(pathsUnder(page.bridge, 'wiki/answers')).toHaveLength(1));
    await page.goTo('/en/library/?tab=wiki');
    expect(await screen.findByTestId('question-desk-input')).toHaveValue(QUESTION);
    expect(screen.queryByTestId('question-desk-file-report')).toBeNull();
  });

  it('searches inside the documents for a question typed where names are found', async () => {
    await open();
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: QUESTION } });
    press(await screen.findByTestId('library-search-inside'));
    expect(await screen.findByTestId('question-desk-results')).toBeInTheDocument();
    expect(screen.getByTestId('question-desk-input')).toHaveValue(QUESTION);
  });

  it('returns to the page that was open', async () => {
    const page = await open();
    const state = () => document.querySelector('[data-library-state]')?.getAttribute('data-library-state');
    press((await screen.findAllByRole('button', { name: /Refund overview/ }))[0]);
    await waitFor(() => expect(state()).toBe('wiki'));
    await page.away();
    await page.goTo('/en/library/?tab=wiki');
    await waitFor(() => expect(state()).toBe('wiki'));
  });
});
