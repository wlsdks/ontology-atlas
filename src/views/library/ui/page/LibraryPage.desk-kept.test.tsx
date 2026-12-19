import { ask, openConversation, openLibrary, pathsUnder, press, prompted } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import enMessages from '@/messages/en.json';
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

/** Whether `sentence` is on screen at any commit from now on. */
function watchFor(sentence: string): () => boolean {
  let seen = false;
  const observer = new MutationObserver(() => { seen ||= document.body.textContent!.includes(sentence); });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}

/** What the question desk still holds after a look at another screen. */
describe('Library question desk across a move inside the app', () => {
  it('holds the question, its evidence and the finished report', async () => {
    const page = await open();
    fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: QUESTION } });
    press(screen.getByTestId('question-desk-search'));
    await screen.findByTestId('question-desk-results');
    press(await screen.findByTestId('question-desk-summarize'));
    await prompted(page.bridge);
    page.bridge.agent.answer(REPORT);
    expect(await screen.findByTestId('question-desk-report')).toHaveTextContent('Once the queued job runs');

    await page.away();
    await screen.findByTestId('away-screen');
    const outdated = watchFor(enMessages.library.questionDesk.report.outdated);
    await page.goTo('/en/library/?tab=wiki');

    expect(await screen.findByTestId('question-desk-input')).toHaveValue(QUESTION);
    expect(outdated()).toBe(false);
    expect(await screen.findByTestId('question-desk-report')).toHaveTextContent('Once the queued job runs');
    expect(screen.getAllByTestId('question-desk-lead').length).toBeGreaterThan(0);
  });

  it('holds a question that was typed and not asked yet', async () => {
    const page = await open();
    fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: QUESTION } });
    await page.away();
    await page.goTo('/en/library/?tab=wiki');
    expect(await screen.findByTestId('question-desk-input')).toHaveValue(QUESTION);
  });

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

  it('keeps no offer to file a typed answer, whose conversation closed with the screen', async () => {
    const page = await open();
    await openConversation();
    await ask(page.bridge, 'What is a refund?');
    page.bridge.agent.answer('A refund returns the money.');
    await screen.findByTestId('library-file-answer');
    await page.away();
    await page.goTo('/en/library/?tab=wiki');
    await openConversation();
    expect(screen.queryByTestId('library-file-answer')).toBeNull();
  });
});
