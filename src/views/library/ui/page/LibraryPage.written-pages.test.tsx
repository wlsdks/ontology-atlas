import { act, fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { openConversation, openLibrary, press, prompted, waitFor } from '@/tests/helpers/library-page-harness';

import enMessages from '../../../../../messages/en.json';

/** What the Library says of the pages the person's own Claude Code wrote, which nothing judged before. */

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: true }));

const SOURCE = 'sources/storage.md';
const FITS = `---
title: Storage
created_by: agent:claude
compiled_at: 2026-09-10T00:00:00Z
sources: [${SOURCE}]
source_hash:
  ${SOURCE}: unmeasured
status: draft
summary: How long records are kept.
---
## Summary
Records are kept for 24 days.

## Facts
- Storage guidance says 24 days. [[src:${SOURCE}#l1]]

## Decisions

## Open questions

## Not in sources
`;
const UNCITED = FITS.replace(` [[src:${SOURCE}#l1]]`, '');
const said = enMessages.library.wiki.writtenPages;

it('names after the turn the page with a fact without a source, not the one that fits, opens it, and names one that is not there any more', async () => {
  const { bridge } = await openLibrary({ runtimes: ['claude-acp'], files: { [SOURCE]: 'Keep records for 24 days.\n', 'wiki/storage.md': UNCITED, 'wiki/fits.md': FITS } });
  const { claude, claude: { talk } } = bridge;
  const chat = await openConversation();
  fireEvent.change(within(chat).getByRole('textbox'), { target: { value: 'Write the pages.' } });
  press(screen.getByTestId('acp-chat-send'));
  await prompted(bridge);
  await act(async () => {
    for (const page of ['storage', 'fits', 'removed']) talk.add(page, did({ tool: 'Write', does: 'change', files: [`wiki/${page}.md`] }));
  });
  expect(screen.queryByTestId('library-written-pages')).toBeNull();
  await act(async () => claude.finish());

  await waitFor(() => expect(screen.getAllByTestId('library-written-page')).toHaveLength(2));
  const [page, removed] = screen.getAllByTestId('library-written-page');
  expect(within(removed!).getByTitle('wiki/removed.md')).toBeInTheDocument();
  expect(removed).toHaveTextContent(said.gone);
  expect(within(page!).getByTitle('wiki/storage.md')).toBeInTheDocument();
  expect(page).toHaveTextContent(said.noUndo);
  press(within(page!).getByRole('button', { name: said.open }));
  await waitFor(() => expect(document.location.search).toContain('storage'));
});
