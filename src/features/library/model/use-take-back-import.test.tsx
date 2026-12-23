import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';

const bridge = vi.hoisted(() => ({ undo: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-library-sources', () => ({ undoTauriSourceImport: bridge.undo }));

import { rememberImport } from '../lib/sources/last-import';
import { importOfferOf, useTakeBackImport } from './use-take-back-import';

const words = en.library.sources;
const row = (relativePath: string, status: 'added' | 'duplicate' | 'renamed' | 'replaced' = 'added') => ({ pickedName: relativePath, status, relativePath, sha256: null, size: 1, reason: null });
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en} timeZone="UTC">{children}</IntlProvider>;

let folder = 0;
let rootPath = '';
beforeEach(() => {
  rootPath = `/folder-${folder += 1}`;
  bridge.undo.mockReset();
});

function offered(canTakeBack = true) {
  // As `useToast` is: another object at every render, on one store.
  const toast = { show: vi.fn(() => ''), dismiss: vi.fn() };
  const onTaking = vi.fn();
  const refresh = vi.fn(async () => undefined);
  const hook = renderHook(
    ({ can, root }) => useTakeBackImport({ rootPath: root, copyScope: root, canTakeBack: () => can, refresh, onTaking, t: useTranslations('library'), toast: { ...toast } }),
    { wrapper, initialProps: { can: canTakeBack, root: rootPath } },
  );
  return { ...hook, toast, onTaking, refresh };
}

it('takes back the last import that wrote something, once, however often it is pressed', async () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  rememberImport(rootPath, 'b', [row('sources/a.txt', 'duplicate')]);
  bridge.undo.mockResolvedValue({ removed: ['sources/a.txt'], kept: [] });
  const { result, toast, onTaking, refresh } = offered();
  const press = result.current.offer!.press;
  act(() => { press(); press(); });
  await waitFor(() => expect(toast.show).toHaveBeenCalledWith('Took back 1 added source', 'success'));
  expect(bridge.undo.mock.calls).toEqual([[rootPath, 'a']]);
  expect(onTaking).toHaveBeenCalledWith(['sources/a.txt']);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(result.current.offer).toBeNull();
});

it('names each copy it left, with the reason', async () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  bridge.undo.mockResolvedValue({ removed: [], kept: [{ relativePath: 'sources/x/a.txt', reason: 'original-gone' }] });
  const { result, toast } = offered();
  act(() => result.current.offer!.press());
  await waitFor(() => expect(toast.show).toHaveBeenCalled());
  expect(toast.show).toHaveBeenLastCalledWith('Nothing was taken back. 1 source stays', 'warning', undefined, { description: `a.txt: ${words.kept.originalGone}` });
});

it('withdraws the notice when a page comes to rest on a copy', () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  const { result, rerender, toast } = offered();
  rerender({ can: true, root: rootPath });
  expect(toast.dismiss).not.toHaveBeenCalled();
  rerender({ can: false, root: rootPath });
  expect(result.current.offer).toBeNull();
  expect(toast.dismiss).toHaveBeenCalledWith(importOfferOf('a'));
});

it('keeps the offer when nothing was tried', async () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  bridge.undo.mockRejectedValue('import-already-running');
  const { result, toast } = offered();
  act(() => result.current.offer!.press());
  await waitFor(() => expect(toast.show).toHaveBeenCalledWith(words.takeBackBusy, 'error'));
  expect(result.current.offer).not.toBeNull();
});

describe("the notice's own Undo", () => {
  it('takes back nothing once another import came after it, and its notice goes', () => {
    rememberImport(rootPath, 'a', [row('sources/a.txt')]);
    const { result, toast, onTaking } = offered();
    const undo = result.current.noticeUndo(rootPath, 'a')!;
    act(() => rememberImport(rootPath, 'b', [row('sources/b.txt')]));
    expect(toast.dismiss.mock.calls).toEqual([[importOfferOf('a')]]);
    act(() => undo());
    expect(bridge.undo).not.toHaveBeenCalled();
    expect(onTaking).not.toHaveBeenCalled();
    expect(result.current.noticeUndo(rootPath, 'a')).toBeUndefined();
    expect(result.current.noticeUndo(rootPath, 'b')).toBeDefined();
  });

  it('takes back nothing in the folder opened after it, and its notice goes', () => {
    const other = `${rootPath}-other`;
    rememberImport(rootPath, 'a', [row('sources/a.txt')]);
    rememberImport(other, 'b', [row('sources/b.txt')]);
    const { result, rerender, toast } = offered();
    const undo = result.current.noticeUndo(rootPath, 'a')!;
    rerender({ can: true, root: other });
    expect(toast.dismiss.mock.calls).toEqual([[importOfferOf('a')]]);
    act(() => undo());
    expect(bridge.undo).not.toHaveBeenCalled();
    expect(result.current.noticeUndo(rootPath, 'a')).toBeUndefined();
  });

  it('is not offered, and takes back nothing, while a page is being written', () => {
    rememberImport(rootPath, 'a', [row('sources/a.txt')]);
    const { result, rerender } = offered();
    const undo = result.current.noticeUndo(rootPath, 'a')!;
    rerender({ can: false, root: rootPath });
    act(() => undo());
    expect(bridge.undo).not.toHaveBeenCalled();
    expect(result.current.noticeUndo(rootPath, 'a')).toBeUndefined();
  });
});

it('says what was taken back though the folder could not be read again', async () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  bridge.undo.mockResolvedValue({ removed: ['sources/a.txt'], kept: [] });
  const { result, toast, refresh } = offered();
  refresh.mockRejectedValue(new Error('no such folder'));
  act(() => result.current.offer!.press());
  await waitFor(() => expect(toast.show).toHaveBeenCalledTimes(2));
  expect(toast.show.mock.calls).toEqual([['Took back 1 added source', 'success'], [en.library.localCompile.refreshFailed, 'error']]);
});

it('offers only the copies that were not there before', () => {
  rememberImport(rootPath, 'a', [row('sources/a.md', 'replaced')]);
  const { result } = offered();
  expect(result.current.offer).toBeNull();
  act(() => rememberImport(rootPath, 'b', [row('sources/a.md', 'replaced'), row('sources/b.md'), row('sources/c 2.md', 'renamed')]));
  expect(result.current.offer?.count).toBe(2);
});
