import { act, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { writeWikiWriteMode } from '@/shared/lib/preferences/library-preferences';
import { askForSummary, openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { digest, wiki } from '@/tests/e2e/library/answers/library-question-desk-harness';

/** What the person chose of a write goes out with each request, and Atlas holds Claude Code to it in Rust. */

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: true }));

const PLAN = '# Plan\n\nLaunch in May.\n';
const FILES = {
  'project.md': '---\nkind: project\nslug: launch\ntitle: Launch\n---\n\n# Launch\n',
  'sources/plan.md': PLAN,
  'sources/late.md': '# Late\n\nNo launch in June.\n',
  'wiki/plan.md': wiki('Plan', 'sources/plan.md', digest(PLAN), 'Launch in May.'),
};

const writePages = async () => press(await screen.findByTestId('library-progress-continue'));
const check = async () => {
  press(await screen.findByTestId('library-open-report'));
  press(await screen.findByTestId('library-check-report-lint'));
};
const summarize = () => askForSummary('When do we launch?');

const open = (door: () => Promise<void>, mode: 'auto' | 'ask', asksForAll = false) => openLibrary({
  files: FILES, address: `/en/library/?tab=${door === writePages ? 'sources' : 'wiki'}`,
  storage: { 'library.wikiWriteMode': mode, 'atlas.agents.askBeforeEveryWrite': asksForAll ? 'on' : 'off' },
});

const STRICTNESS = ['follows', 'asks-each-write', 'reads-only'] as const;

it.each([
  ['writes pages by the settings of Claude Code', writePages, 'auto', false, 'follows'],
  ['asks before each page where the person wants that', writePages, 'ask', false, 'asks-each-write'],
  ['asks before each page where every write is to ask', writePages, 'auto', true, 'asks-each-write'],
  ['asks before any write while a question is answered', summarize, 'auto', false, 'asks-each-write'],
  ['only reads in a check of the wiki', check, 'auto', false, 'reads-only'],
] as const)('%s', async (_, door, mode, asksForAll, limit) => {
  const { bridge } = await open(door, mode, asksForAll);
  await door();
  await prompted(bridge);
  const opened = bridge.claude.talk.did.opened[0]!;
  const strictest = Math.max(STRICTNESS.indexOf(opened.limit), STRICTNESS.indexOf(opened.limitOfTalk));
  expect(STRICTNESS[strictest]).toBe(limit);
});

it('holds the turn that runs to the choice the moment the person makes it', async () => {
  const { bridge } = await open(writePages, 'auto');
  await writePages();
  await prompted(bridge);
  act(() => writeWikiWriteMode('ask'));
  await waitFor(() => expect(bridge.claude.talk.did.held.at(-1)?.limitOfTalk).toBe('asks-each-write'));
});
