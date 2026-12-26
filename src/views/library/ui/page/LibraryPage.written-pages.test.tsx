import { act, fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { openConversation, openLibrary, press, waitFor } from '@/tests/helpers/library-page-harness';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';

import enMessages from '../../../../../messages/en.json';

/** What the Library says of the pages the person's own Claude Code wrote, which nothing judged before. */

const at = vi.hoisted(() => ({ talk: null as StandinTalk | null }));
vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: true }));
vi.mock('@/features/acp-session/model/talk/page-talk-wire', () => ({
  pageTalkWire: new Proxy({}, { get: (_, act: keyof StandinTalk['wire']) => at.talk!.wire[act], ownKeys: () => Object.keys(at.talk!.wire), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }),
}));

vi.mock('@/features/terminal', () => ({ openTerminal: () => ({ focus: () => {}, close: () => {} }), TerminalPane: () => null }));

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

it('names after the turn the page with a fact without a source, not the one that fits, and opens it', async () => {
  const talk = standinTalk();
  at.talk = talk;
  await openLibrary({ runtimes: ['claude-acp'], files: { [SOURCE]: 'Keep records for 24 days.\n', 'wiki/storage.md': UNCITED, 'wiki/fits.md': FITS } });
  const chat = await openConversation();
  fireEvent.change(within(chat).getByRole('textbox'), { target: { value: 'Write the pages.' } });
  press(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(talk.did.opened).toHaveLength(1));
  await act(async () => talk.begin('Write the pages.'));
  await act(async () => {
    for (const page of ['storage', 'fits']) talk.add(page, did({ tool: 'Write', does: 'change', files: [`wiki/${page}.md`] }));
  });
  expect(screen.queryByTestId('library-written-pages')).toBeNull();
  await act(async () => talk.finish());

  const page = await screen.findByTestId('library-written-page');
  expect(within(page).getByTitle('wiki/storage.md')).toBeInTheDocument();
  expect(page).toHaveTextContent(said.noUndo);
  press(within(page).getByRole('button', { name: said.open }));
  await waitFor(() => expect(document.location.search).toContain('storage'));
});
