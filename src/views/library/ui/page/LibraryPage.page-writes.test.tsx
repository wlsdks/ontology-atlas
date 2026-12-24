import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { HOLDS, writeRule } from '@/tests/helpers/write-rule-stand-in';
import { writeWikiWriteMode } from '@/shared/lib/preferences/library-preferences';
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

interface Asked {
  text?: string;
  mode?: 'auto' | 'ask';
  foldsCase?: boolean;
  /** Whether "Ask before every write" is on. */
  asksForAll?: boolean;
  /** Where Rust places the file. */
  place?: 'allow-inside-vault' | 'allow-inside-vault-hidden' | 'ask';
  /** Rust's rule holds the write, as `src-tauri/crates/agent-writes` tests that it does. */
  ruleHolds?: boolean;
  /** What the app answers to a command in place of `folder()`, the folder's own answer. */
  answers?: Record<string, (folder: () => Promise<unknown>) => Promise<unknown>>;
}

/**
 * The agent asks to write `file` in a turn the person started. Unless a case says otherwise the
 * app's own rule applies a Markdown edit without a card: Rust places the file in the folder, undo is
 * ready and "Ask before every write" is off.
 */
async function agentWrites(file: string, { text = FITS, mode = 'auto', foldsCase, asksForAll = false, place = 'allow-inside-vault', ruleHolds = false, answers = {} }: Asked = {}) {
  if (ruleHolds) writeRule.answer = HOLDS;
  const page = await openLibrary({
    files: FILES, foldsCase, permissionFile: file, permissionText: text, filePermission: true, pathVerdict: place,
    storage: { 'library.wikiWriteMode': mode, 'atlas.agents.askBeforeEveryWrite': asksForAll ? 'on' : 'off' }, address: '/en/library/?tab=sources',
  });
  const { invoke } = page.bridge;
  page.bridge.invoke = (command, args) => answers[command]?.(() => invoke(command, args)) ?? invoke(command, args);
  press(await screen.findByTestId('library-progress-continue'));
  await prompted(page.bridge);
  page.bridge.agent.read();
  page.bridge.agent.wait();
  return page;
}

afterEach(() => { vi.useRealTimers(); writeRule.reset(); });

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
    ['the check fails', 'wiki/storage.md', { answers: { wiki_judge_page_write: () => Promise.reject('folder-unreadable') } }],
    ['it is a saved answer', 'wiki/answers/original.md', {}],
  ])('asks before a wiki page is saved when %s', async (_why, file, options) => {
    const page = await agentWrites(file, options);
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });

  /* A page that fits is still a file: it is saved unasked only where the app would save any other. */
  it.each([
    ['"Ask before every write" is on', 'wiki/storage.md', { asksForAll: true }],
    ['a link takes it out of the folder', 'wiki/storage.md', { place: 'ask' }],
    ['the turn has no restore point', 'wiki/storage.md', { answers: { agent_undo_begin_turn: () => Promise.reject('undo-store-unavailable') } }],
    ['undo does not copy the file', 'wiki/storage.md', { ruleHolds: true }],
    ['agents read the file as instructions', 'wiki/CLAUDE.md', { ruleHolds: true }],
    ['it lies in a hidden folder', 'wiki/.claude/commands/x.md', { place: 'allow-inside-vault-hidden' }],
    ['the wiki is spelled Wiki and "Ask before every write" is on', 'Wiki/storage.md', { foldsCase: true, asksForAll: true }],
    ['the wiki is spelled Wiki and a link takes it out of the folder', 'Wiki/storage.md', { foldsCase: true, place: 'ask' }],
    ['the path holds an empty step and "Ask before every write" is on', '/wiki/storage.md', { asksForAll: true }],
    ['the path holds an empty step and a link takes it out of the folder', '/wiki/storage.md', { place: 'ask' }],
    ['the path holds a dot step and "Ask before every write" is on', './wiki/storage.md', { asksForAll: true }],
    ['the path holds a dot step and a link takes it out of the folder', './wiki/storage.md', { place: 'ask' }],
  ] satisfies [string, string, Asked][])('asks before a wiki page that fits is saved when %s', async (_why, file, options) => {
    const page = await agentWrites(file, options);
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });

  it('asks before a wiki page is saved when the person chose to be asked while it was checked', async () => {
    let letGo!: () => void;
    const held = new Promise<void>((resolve) => { letGo = resolve; });
    const check = vi.fn((folder: () => Promise<unknown>) => held.then(folder));
    const page = await agentWrites('wiki/storage.md', { answers: { wiki_judge_page_write: check } });
    await waitFor(() => expect(check).toHaveBeenCalled());
    act(() => writeWikiWriteMode('ask'));
    letGo();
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
    const page = await agentWrites('wiki/storage.md', { answers: { wiki_judge_page_write: check } });
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(PAGE_CHECK_LIMIT_MS));
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(answered(page)).toEqual([]);
  });
});
