import { beforeEach, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => tauri);

import { filesUndone, filesUndoneIn, toldOfFilesUndone } from './files-undone';
import { undoAgentChanges, type UndoOutcome } from './tauri-agent-undo';

const group = (id: string, path: string) => ({ id, turn: 1, undone: true, undoUnfinished: false, mayHoldOthers: false, files: [{ path, change: 'created' as const, heldBack: null }] });
const undoes = async (restored: string[]) => {
  const changes = { conversationId: 'chat', groups: [group('1', 'a.md'), group('2', 'b.md')], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] };
  tauri.invoke.mockResolvedValue({ restored, refused: [], changes } satisfies UndoOutcome);
  await undoAgentChanges('/vault', 'chat', null, []);
};

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  filesUndone.reset();
});

it('names what this undo put back, not what an earlier one did', async () => {
  await undoes(['2']);
  expect(filesUndoneIn('chat')).toEqual(['b.md']);
});

it('keeps a file that is undone after the message about another', async () => {
  await undoes(['1']);
  const told = { conversationId: 'chat', files: filesUndoneIn('chat') };
  await undoes(['2']);
  toldOfFilesUndone(told);
  expect(filesUndoneIn('chat')).toEqual(['b.md']);
});
