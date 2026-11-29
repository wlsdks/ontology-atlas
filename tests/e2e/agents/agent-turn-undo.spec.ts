import { expect, test, type Page } from '@playwright/test';

import { openLibraryWorkScenario } from '../library-work-harness';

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
    const groups: { id: string; turn: number; undone: boolean; files: { path: string; change: string; editedSince: boolean }[] }[] = [];
    let turns = 0;
    let open: number | null = null;
    const changes = (conversationId: unknown) => ({ conversationId, groups: groups.map((group) => ({ ...group, files: [...group.files] })) });
    const answer = (command: string, args: Record<string, unknown>): unknown => {
      if (command === 'agent_undo_begin_turn') {
        turns += 1;
        open = turns;
        return { turnId: String(turns), cost: { files: 3, readFiles: 3, readBytes: 300, storedBytes: 300 }, elapsedMs: 1, storeBytes: 300 };
      }
      if (command === 'agent_undo_close_group') return 0;
      if (command === 'agent_undo_end_turn') {
        if (open !== null) groups.push({ id: `${open}-1`, turn: open, undone: false, files: [{ path: 'wiki/architecture.md', change: 'created', editedSince: false }] });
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

test('a turn snapshots before the agent hears it, and its change can be undone from the list', async ({ page }) => {
  const undoLog = await installUndoStore(page);
  const harness = await openLibraryWorkScenario(page);

  // The snapshot is taken before the prompt reaches the agent, keyed by the ACP session.
  const order = (await undoLog()).map((call) => call.command);
  expect(order.indexOf('agent_undo_begin_turn')).toBeGreaterThanOrEqual(0);
  expect(order.indexOf('agent_undo_begin_turn')).toBeLessThan(order.indexOf('prompt'));

  await harness.read(page);
  await harness.wait(page);
  await page.getByTestId('acp-permission-allow').click();
  await harness.write(page);
  await harness.finish(page);

  const changes = page.getByTestId('agent-undo-changes');
  await expect(changes).toBeVisible();
  await expect(changes).toContainText('Changed this conversation');
  const group = changes.getByTestId('agent-undo-group');
  await expect(group).toHaveCount(1);
  await expect(group).toContainText('wiki/architecture.md');
  await expect(group).toHaveAttribute('data-undone', 'false');

  await group.getByTestId('agent-undo-group-button').click();
  await expect(group).toHaveAttribute('data-undone', 'true');
  await expect(group).toContainText('Undone');
  await expect(changes.getByTestId('agent-undo-all')).toBeDisabled();

  const calls = await undoLog();
  const begin = calls.find((call) => call.command === 'agent_undo_begin_turn');
  const undo = calls.find((call) => call.command === 'agent_undo_undo');
  expect(undo?.args).toEqual({ rootPath: begin?.args.rootPath, conversationId: begin?.args.conversationId, groupId: '1-1' });
  expect(calls.findIndex((call) => call.command === 'agent_undo_end_turn')).toBeLessThan(calls.indexOf(undo!));
});
