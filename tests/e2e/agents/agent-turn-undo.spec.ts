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
 * Stands in for the native undo store behind the library harness's bridge: it records each call
 * in order beside the agent's prompts and answers as `src-tauri/crates/agent-undo` does, so the
 * panel's list and its Undo are driven exactly as the app drives them.
 */
async function installUndoStore(page: Page) {
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
    const log: { command: string; args: Record<string, unknown> }[] = [];
    const groups: { id: string; turn: number; undone: boolean; undoUnfinished: boolean; mayHoldOthers: boolean; files: { path: string; change: string; heldBack: string | null }[] }[] = [];
    let turns = 0;
    let open: number | null = null;
    const changes = (conversationId: unknown) => ({ conversationId, groups: groups.map((group) => ({ ...group, files: [...group.files] })), unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
    const answer = (command: string, args: Record<string, unknown>): unknown => {
      if (command === 'agent_undo_begin_turn') {
        turns += 1;
        open = turns;
        return { turnId: String(turns), cost: { files: 3, readFiles: 3, readBytes: 300, storedBytes: 300 }, elapsedMs: 1, storeBytes: 300 };
      }
      if (command === 'agent_undo_close_group') return 0;
      if (command === 'agent_undo_tracks') return (args.paths as unknown[]).map(() => true);
      if (command === 'agent_undo_end_turn') {
        if (open !== null) groups.push({ id: `${open}-1`, turn: open, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [{ path: 'wiki/architecture.md', change: 'created', heldBack: null }] });
        open = null;
        return null;
      }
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
            if (command === 'acp_send' && String(args.line ?? '').includes('"session/prompt"')) log.push({ command: 'prompt', args: {} });
            if (!command.startsWith('agent_undo_')) return original(command, args);
            log.push({ command, args });
            try { return Promise.resolve(answer(command, args)); } catch (error) { return Promise.reject(error); }
          },
        };
      },
    });
    (window as unknown as { __agentUndoLog: () => typeof log }).__agentUndoLog = () => [...log];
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
  await harness.read(page);
  await harness.wait(page);
  return harness;
}

test('with undo ready, the write applies without a card and is listed for Undo', async ({ page }) => {
  const undoLog = await installUndoStore(page);
  const harness = await sendTypedPatchTurn(page);
  await harness.write(page);
  await harness.finish(page);

  await expect(page.locator('[data-acp-entry="notice"]').filter({ hasText: 'Applied without review: Edit a concept · capabilities/task-review' })).toHaveCount(1);
  await expect(page.getByTestId('acp-permission-card')).toHaveCount(0);
  const box = page.getByTestId('agent-undo-changes');
  await expect(box).toContainText('Changed by this request');
  await box.getByTestId('agent-undo-request-button').click();
  await expect(box.getByTestId('agent-undo-file')).toHaveAttribute('data-undone', 'true');
  await expect(box.getByTestId('agent-undo-saved')).toHaveText('All undone');
  const calls = await undoLog();
  const order = calls.map((call) => call.command);
  expect(order.indexOf('agent_undo_begin_turn')).toBeGreaterThanOrEqual(0);
  expect(order.indexOf('agent_undo_begin_turn')).toBeLessThan(order.indexOf('prompt'));
  // Undo names the snapshot's own folder and conversation, and the group, once the turn has ended.
  const begin = calls.find((call) => call.command === 'agent_undo_begin_turn');
  const undo = calls.find((call) => call.command === 'agent_undo_undo');
  expect(undo?.args).toEqual({ rootPath: begin?.args.rootPath, conversationId: begin?.args.conversationId, groupId: '1-1', unsaved: [] });
  expect(order.indexOf('agent_undo_end_turn')).toBeLessThan(order.indexOf('agent_undo_undo'));
});
