import { openLibrary, press, prompted, selectText, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { digest, wiki } from '@/tests/e2e/library/answers/library-question-desk-harness';

const REFUNDS = 'sources/refund-handling.md';
const REFUND_TEXT = '# Refund handling\nRefund approval queues a stock restoration job.\n';
const DECISION = 'sources/refund-decision-2026-11-03.md';
const FACT = 'Refund approval queues a stock restoration job.';
const QUESTION = 'When does refund approval restore stock?';
const ANSWER = 'wiki/answers/original.md';
const answerBody = (days: number) => `## Summary\nStock returns after ${days} days.\n\n## Facts\n- Stock returns after ${days} days. [[src:${REFUNDS}#l2]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;
const ANSWER_PAGE = `---
title: ${QUESTION}
created_by: human
compiled_at: 2026-09-10T00:00:00Z
sources: [${REFUNDS}]
source_hash:
  ${REFUNDS}: unmeasured
status: draft
summary: Retained account.
answer_thread: wiki/answers/original
answer_observed_at: 2026-09-10T00:00:00Z
answer_scope_sources: [${REFUNDS}]
answer_source_observations:
  ${REFUNDS}: ${digest(REFUND_TEXT)}
---
${answerBody(24)}`;
const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n',
  [REFUNDS]: REFUND_TEXT,
  'wiki/refund-overview.md': wiki('Refund overview', REFUNDS, digest(REFUND_TEXT), FACT),
};

const open = (files: Record<string, string> = {}, tab = 'wiki', width = 1512) =>
  openLibrary({ files: { ...FILES, ...files }, address: `/en/library/?tab=${tab}`, width });

/** The one request in the conversation, as the person sees it, with the text that went out. */
async function sentRequest(page: LibraryPage) {
  await prompted(page.bridge);
  const chat = screen.getByTestId('acp-chat-panel');
  await waitFor(() => expect(chat.querySelectorAll('[data-acp-entry="user"]')).toHaveLength(1));
  return chat.querySelector('[data-acp-entry="user"]')!.textContent;
}

async function askDesk() {
  fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: QUESTION } });
  press(screen.getByTestId('question-desk-search'));
  press(await screen.findByTestId('question-desk-summarize'));
}

describe('a request the Library writes is one sentence in the conversation', () => {
  it('names how many sources the pages are written from, with the whole text one press away', async () => {
    const page = await open({ [DECISION]: 'Refunds take 18 days.\n', 'sources/interview.md': 'We wait.\n' }, 'sources');
    press(await screen.findByTestId('library-progress-continue'));
    expect(await sentRequest(page)).toBe('Write wiki pages from 2 sources');
    press(screen.getByTestId('acp-chat-request-full'));
    expect(await screen.findByTestId('acp-chat-request-dialog')).toHaveTextContent(DECISION);
  });

  it('says the pages are written again when their source changed', async () => {
    const page = await open({ [REFUNDS]: `${REFUND_TEXT}It takes 18 days.\n` });
    press(await screen.findByTestId('library-wiki-wiki/refund-overview'));
    press(await screen.findByTestId('library-wiki-rewrite'));
    expect(await sentRequest(page)).toBe('Rewrite wiki pages from 1 changed source');
  });

  it('names the new source an answer is written again with', async () => {
    const page = await open({ [ANSWER]: ANSWER_PAGE, [DECISION]: 'Refunds take 18 days.\n' }, 'sources');
    press(await screen.findByTestId('library-questions-open'));
    press(await screen.findByTestId('answer-refresh-start'));
    await screen.findByTestId('answer-refresh-stop');
    press(await screen.findByTestId('library-open-conversation'));
    expect(await sentRequest(page)).toBe('Rewrite the answer with a new source: refund decision 2026-11-03');
  });

  it("shows the person's own question from the search field and from a passage", async () => {
    const desk = await open();
    await askDesk();
    expect(await sentRequest(desk)).toBe(QUESTION);
    desk.leave();

    const page = await open();
    press(await screen.findByTestId('library-wiki-wiki/refund-overview'));
    selectText(await within(await screen.findByTestId('library-reading-pane')).findByText('Refund overview.', { selector: 'p' }));
    press(await screen.findByTestId('library-ask-evidence'));
    expect(await sentRequest(page)).toBe('Where from?');
  });
});
