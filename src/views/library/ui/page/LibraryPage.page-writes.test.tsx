import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { PAGE_CHECK_LIMIT_MS } from '../../lib/turns/check-in-time';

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
const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Knowledge review\nslug: knowledge-review\n---\n# Knowledge review\n',
  [SOURCE]: 'Keep records for 24 days.\n',
};

type Page = Awaited<ReturnType<typeof openLibrary>>;

const answered = ({ bridge }: Page) => bridge.sent.filter(({ method, message }) => method === 'response' && message.id === 902)
  .map(({ message }) => (message.result as { outcome?: { optionId?: string } } | undefined)?.outcome?.optionId);

/**
 * The agent asks to write `file` in a turn the person started, where the app's own rule applies a
 * Markdown edit without a card: Rust places the file in the folder, undo is ready and "Ask before
 * every write" is off.
 */
async function agentWrites(file: string, { text = FITS, mode = 'auto', foldsCase, check }: { text?: string; mode?: 'auto' | 'ask'; foldsCase?: boolean; check?: () => Promise<unknown> } = {}) {
  const page = await openLibrary({
    files: FILES, foldsCase, permissionFile: file, permissionText: text, filePermission: true, pathVerdict: 'allow-inside-vault',
    storage: { 'library.wikiWriteMode': mode, 'atlas.agents.askBeforeEveryWrite': 'off' }, address: '/en/library/?tab=sources',
  });
  const { invoke } = page.bridge;
  if (check) page.bridge.invoke = (command, args) => (command === 'wiki_judge_page_write' ? check() : invoke(command, args));
  press(await screen.findByTestId('library-progress-continue'));
  await prompted(page.bridge);
  page.bridge.agent.read();
  page.bridge.agent.wait();
  return page;
}

afterEach(() => { vi.useRealTimers(); });

describe('an agent write where the app applies a Markdown edit without a card', () => {
  it.each([
    ['a note outside the wiki', 'notes/plan.md', { mode: 'ask' }],
    ['a wiki page that fits', 'wiki/storage.md', {}],
    ['a file in a folder the disk keeps apart from the wiki', 'Wiki/storage.md', { mode: 'ask', foldsCase: false }],
  ] as const)('saves %s at once', async (_what, file, options) => {
    const page = await agentWrites(file, options);
    await waitFor(() => expect(answered(page)).toEqual(['allow']));
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
  });

  it.each([
    ['the page does not fit', 'wiki/storage.md', { text: UNCITED }],
    ['the check fails', 'wiki/storage.md', { check: () => Promise.reject('folder-unreadable') }],
    ['it is a saved answer', 'wiki/answers/original.md', {}],
  ])('asks before a wiki page is saved when %s', async (_why, file, options) => {
    const page = await agentWrites(file, options);
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });

  it.each([
    ['an empty step', '/wiki/storage.md', undefined],
    ['a dot step', './wiki/storage.md', undefined],
    ['a folder the disk opens as the wiki', 'Wiki/storage.md', true],
  ])('checks a page the person wants to be asked about when its path holds %s', async (_what, file, foldsCase) => {
    const page = await agentWrites(file, { mode: 'ask', foldsCase });
    expect(await screen.findByText(enMessages.acpChat.permission.pageFits)).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });

  it('asks before a wiki page is saved when its check is not back in time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const check = vi.fn(() => new Promise<never>(() => {}));
    const page = await agentWrites('wiki/storage.md', { check });
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(PAGE_CHECK_LIMIT_MS));
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });
});
