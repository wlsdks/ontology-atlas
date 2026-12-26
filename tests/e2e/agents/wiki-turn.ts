import { expect, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness, type LibraryWorkToolCall } from '../library-work-harness';
import { openWikiPlace } from '../library/wiki-place';
import { openFolderFromFirstRun } from '../open-folder';

export interface WrittenGroup {
  paths: readonly string[];
  change?: 'created' | 'modified';
  /** The person edited it since: its undo is refused. */
  edited?: boolean;
}

/**
 * The undo store as the app answers for it: each turn's groups come from `leave`, an undo by id puts
 * one back, and one the person edited is refused. The page never sees that it is a stand-in.
 */
async function installUndoStore(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
    type Written = { paths: readonly string[]; change?: string; edited?: boolean };
    type Group = { id: string; turn: number; undone: boolean; undoUnfinished: boolean; mayHoldOthers: boolean; files: { path: string; change: string; heldBack: string | null }[] };
    const groups: Group[] = [];
    let next: Written[] = [];
    let turns = 0;
    const changes = (conversationId: unknown) => ({
      conversationId,
      groups: groups.map((group, at) => ({
        ...group,
        files: group.files.map((file) => ({
          ...file,
          heldBack: file.heldBack ?? (groups.slice(at + 1).some((later) => !later.undone && later.files.some(({ path }) => path === file.path)) ? 'laterWrite' : null),
        })),
      })),
      unrecorded: false,
      cutShort: null, changedByOthers: [], cannotTell: [],
    });
    const answer = (command: string, args: Record<string, unknown>): unknown => {
      if (command === 'agent_undo_begin_turn') return { turnId: String(turns + 1), cost: { files: 3, readFiles: 3, readBytes: 300, storedBytes: 300 }, elapsedMs: 1, storeBytes: 300 };
      if (command === 'agent_undo_close_group') return 0;
      if (command === 'agent_undo_tracks') return (args.paths as unknown[]).map(() => true);
      if (command === 'agent_undo_changes') return changes(args.conversationId);
      if (command === 'agent_undo_end_turn') {
        if (next.length > 0) turns += 1;
        next.forEach(({ paths, change = 'created', edited }, index) => groups.push({
          id: `${turns}-${index + 1}`, turn: turns, undone: false, undoUnfinished: false, mayHoldOthers: false,
          files: paths.map((path) => ({ path, change, heldBack: edited ? 'edited' : null })),
        }));
        next = [];
        return null;
      }
      if (command !== 'agent_undo_undo') throw new Error(`unknown undo command ${command}`);
      const listed = changes(args.conversationId).groups;
      const restored: string[] = [];
      const refused: { id: string; files: { path: string; reason: string | null }[] }[] = [];
      for (const group of groups.toReversed()) {
        if (group.undone || (args.groupId !== null && args.groupId !== group.id)) continue;
        const held = listed.find(({ id }) => id === group.id)!.files.filter((file) => file.heldBack);
        if (held.length > 0) refused.push({ id: group.id, files: held.map((file) => ({ path: file.path, reason: file.heldBack })) });
        else {
          group.undone = true;
          restored.push(group.id);
        }
      }
      return { restored, refused, changes: changes(args.conversationId) };
    };
    let internals: { invoke: Invoke } | undefined;
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      get: () => internals,
      set: (value: { invoke: Invoke }) => {
        const original = value.invoke;
        internals = {
          ...value,
          invoke: (command, args = {}) => {
            if (!command.startsWith('agent_undo_')) return original(command, args);
            try { return Promise.resolve(answer(command, args)); } catch (error) { return Promise.reject(error); }
          },
        };
      },
    });
    (window as unknown as { __leaveGroups: (written: Written[]) => void }).__leaveGroups = (written) => { next = written; };
  });
}

/** A page the wiki's rule lets through without a card. */
const FITTING_PAGE = `---
title: Architecture
created_by: agent:claude
compiled_at: 2026-09-20T00:00:00.000Z
sources:
  - sources/architecture.docx
source_hash: abc123
status: compiled
summary: What the architecture page records and where it came from.
---

## Summary

The renderer is a custom canvas surface. [[src:sources/architecture.docx#p1]]

## Facts

- State lives in React and the URL. [[src:sources/architecture.docx#p2]]

## Decisions

- Another renderer needs a decision. [[src:sources/architecture.docx#p3]]

## Open questions

- Nothing outstanding.

## Not in sources

- Nothing.
`;

export interface WikiTurn {
  harness: LibraryWorkHarness;
  ask(text: string): Promise<void>;
  /** One file tool call, by Claude's own tool name; a second call with the same id moves it on. */
  file(id: string, tool: 'Read' | 'Write' | 'Edit', path: string, status?: LibraryWorkToolCall['status']): Promise<void>;
  /** A page the agent asks to write, which the wiki's rule answers without a card. */
  writeUnasked(): Promise<void>;
  /** The writes the running turn will turn out to have made. */
  leave(groups: readonly WrittenGroup[]): Promise<void>;
  end(text: string): Promise<void>;
}

/** The Wiki with its conversation open, an agent the test drives, and undo ready. */
export async function openWikiTurn(page: Page, options: { locale?: string; width?: number; height?: number } = {}): Promise<WikiTurn> {
  const { locale = 'en', width = 1512, height = 950 } = options;
  await page.setViewportSize({ width, height });
  await seedFirstRunSeen(page);
  await installUndoStore(page);
  const harness = await installLibraryWorkHarness(page, {
    writeMode: 'auto', filePermission: true, permissionText: FITTING_PAGE, askBeforeEveryWrite: false, placed: 'in-vault',
  });
  await openFolderFromFirstRun(page, locale);
  await page.goto(`/${locale}/library/?guides=off&e2e=1`);
  await openWikiPlace(page);
  await page.getByTestId('library-open-conversation').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  return {
    harness,
    async ask(text) {
      await chat.getByRole('textbox').fill(text);
      await page.getByTestId('acp-chat-send').click();
      await expect(chat).toHaveAttribute('data-acp-status', 'thinking');
    },
    file: (id, tool, path, status = 'completed') => harness.tool(page, {
      toolCallId: id, title: `${tool} ${path}`, kind: tool === 'Read' ? 'read' : 'edit', status, rawInput: { file_path: path },
    }),
    async writeUnasked() {
      await harness.read(page);
      await harness.wait(page);
      await harness.write(page);
    },
    leave: (groups) => page.evaluate((written) => (window as unknown as { __leaveGroups: (written: unknown) => void }).__leaveGroups(written), groups),
    async end(text) {
      await harness.answer(page, text);
      await expect(chat).toHaveAttribute('data-acp-status', 'ready');
    },
  };
}
