import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { openFolderFromFirstRun } from '../open-folder';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openWikiPlace } from '../library/wiki-place';

interface UndoCall {
  command: string;
  args: Record<string, unknown>;
}

/**
 * Stands in for the native undo store behind the library harness's bridge: it keeps the turn's one
 * write once the agent made it, as Rust does beneath the talk, records each call and answers as `src-tauri/crates/agent-undo` does, so the
 * panel's list and its Undo are driven exactly as the app drives them.
 */
async function installUndoStore(page: Page) {
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
    const log: { command: string; args: Record<string, unknown> }[] = [];
    const groups: { id: string; turn: number; undone: boolean; undoUnfinished: boolean; mayHoldOthers: boolean; files: { path: string; change: string; heldBack: string | null }[] }[] = [];
    const changes = (conversationId: unknown) => ({ conversationId, groups: groups.map((group) => ({ ...group, files: [...group.files] })), unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
    const answer = (command: string, args: Record<string, unknown>): unknown => {
      if (command === 'agent_undo_changes') return changes(args.conversationId);
      if (command === 'agent_undo_undo') {
        const restored = groups.filter((group) => !group.undone && (args.groupId === null || group.id === args.groupId));
        for (const group of restored) group.undone = true;
        return { restored: restored.map((group) => group.id), refused: [], changes: changes(args.conversationId) };
      }
      throw new Error(`unknown undo command ${command}`);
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
            log.push({ command, args });
            try { return Promise.resolve(answer(command, args)); } catch (error) { return Promise.reject(error); }
          },
        };
      },
    });
    const page = window as unknown as { __agentUndoLog: () => typeof log; __agentUndoKept: () => void };
    page.__agentUndoLog = () => [...log];
    page.__agentUndoKept = () => void groups.push({ id: '1-1', turn: 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [{ path: 'wiki/architecture.md', change: 'created', heldBack: null }] });
  });
  return () => page.evaluate(() => (window as unknown as { __agentUndoLog: () => UndoCall[] }).__agentUndoLog());
}

/**
 * A turn the person types, asking for an Atlas concept patch: the write the app's own rule judges,
 * since a Library round and a wiki page in Ask each time keep their card whatever undo says.
 */
async function sendTypedPatchTurn(page: Page) {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, { askBeforeEveryWrite: false, permissionKind: 'ontology-patch' });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/library/?guides=off&e2e=1');
  await openWikiPlace(page);
  await page.getByTestId('library-open-conversation').click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await page.getByTestId('acp-chat-panel').getByRole('textbox').fill('Tighten the task review concept.');
  await page.getByTestId('acp-chat-send').click();
  return harness;
}

test('with undo ready, the write applies without a card and is listed for Undo', async ({ page }) => {
  const undoLog = await installUndoStore(page);
  const harness = await sendTypedPatchTurn(page);
  await harness.tool(page, { toolCallId: 'patch', title: 'mcp__atlas-vault__patch_concept', kind: 'edit', status: 'completed', rawInput: { slug: 'capabilities/task-review' } });
  await page.evaluate(() => (window as unknown as { __agentUndoKept: () => void }).__agentUndoKept());
  await harness.finish(page);

  await expect(page.getByTestId('acp-permission-card')).toHaveCount(0);
  const box = page.getByTestId('agent-undo-changes');
  await expect(box).toContainText('Changed by this request');
  await box.getByTestId('agent-undo-request-button').click();
  await expect(box.getByTestId('agent-undo-file')).toHaveAttribute('data-undone', 'true');
  await expect(box.getByTestId('agent-undo-saved')).toHaveText('All undone');
  const calls = await undoLog();
  // Rust opens and ends the turn's record; Undo names the folder, the conversation and the group.
  const undo = calls.find((call) => call.command === 'agent_undo_undo');
  expect(undo?.args).toEqual({ rootPath: harness.agents.now.opening.folder, conversationId: harness.agents.now.id, groupId: '1-1', unsaved: [] });
});
