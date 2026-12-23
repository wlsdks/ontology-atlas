import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Shown = { message: string; tone: string; action?: { label: string; onClick: () => void } };

const world = vi.hoisted(() => ({
  files: new Map<string, string>(),
  shown: [] as Shown[],
  removed: [] as string[],
}));

vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', () => ({
  useToast: () => ({
    show: (message: string, tone: string, action?: Shown['action']) => {
      world.shown.push({ message, tone, action });
      return `toast-${world.shown.length}`;
    },
    dismiss: vi.fn(),
  }),
}));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultActions: () => ({ markSelfWrite: vi.fn(), unmarkSelfWrite: vi.fn() }) }));
vi.mock('@/shared/lib/organization/today-stamp', () => ({ todayStamp: () => '2026-12-05' }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  createTauriVaultTextFile: async (_root: string, path: string, content: string) => {
    if (world.files.has(path)) return false;
    world.files.set(path, content);
    return true;
  },
}));

import { holdEditorText } from '@/entities/docs-vault';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';

import { useKeepNote } from './use-keep-note';

const NOTE = 'sources/notes/2026-12-05-1.md';

async function keep(text: string) {
  const removeFile = async (path: string, written: string) => {
    if (world.files.get(path) !== written) throw new ChangedOnDiskError(path, NaN, NaN, 'changed on disk');
    world.removed.push(path);
    world.files.delete(path);
  };
  const { result } = renderHook(() => useKeepNote({ rootPath: '/acme', removeFile, onChanged: vi.fn() }));
  await act(async () => {
    await result.current(text);
  });
  const kept = world.shown.find((toast) => toast.message === 'kept');
  if (!kept?.action) throw new Error('the kept toast offers no Undo');
  return kept.action.onClick;
}

describe('keeping a typed sentence as a note', () => {
  beforeEach(() => {
    world.files.clear();
    world.shown = [];
    world.removed = [];
  });

  it('takes the note back with Undo while it still holds exactly what was typed', async () => {
    const undo = await keep('Finance signs off refunds above 300');
    expect(world.files.get(NOTE)).toBe('Finance signs off refunds above 300');
    await act(async () => undo());
    await vi.waitFor(() => expect(world.removed).toEqual([NOTE]));
    expect(world.shown.at(-1)).toMatchObject({ message: 'undone', tone: 'success' });
  });

  it('leaves a note that changed since it was kept, and says so', async () => {
    const undo = await keep('The ledger closes on the 25th');
    world.files.set(NOTE, 'The ledger closes on the 25th\n\nAdded by someone else.');
    await act(async () => undo());
    await vi.waitFor(() => expect(world.shown.at(-1)).toMatchObject({ message: 'undoRefused', tone: 'warning' }));
    expect(world.removed).toEqual([]);
    expect(world.files.get(NOTE)).toBe('The ledger closes on the 25th\n\nAdded by someone else.');
  });

  it('leaves a note with words still unsaved in the editor, and says so', async () => {
    const undo = await keep('Refunds go through finance');
    const release = holdEditorText('local:acme', 'sources/notes/2026-12-05-1');
    await act(async () => undo());
    release();
    expect(world.shown.at(-1)).toMatchObject({ message: 'undoRefused', tone: 'warning' });
    expect(world.files.get(NOTE)).toBe('Refunds go through finance');
  });

  it('leaves the folder alone when the note is already gone', async () => {
    const undo = await keep('Asked for the November tally');
    world.files.delete(NOTE);
    await act(async () => undo());
    await vi.waitFor(() => expect(world.shown.at(-1)).toMatchObject({ message: 'undoRefused', tone: 'warning' }));
    expect(world.removed).toEqual([]);
  });
});
