import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';

const bridge = vi.hoisted(() => ({ undo: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-library-sources', () => ({ undoTauriSourceImport: bridge.undo }));

import { rememberImport } from '../lib/sources/last-import';
import { IMPORT_OFFER, useTakeBackImport } from './use-take-back-import';

const words = en.library.sources;
const row = (relativePath: string, status: 'added' | 'duplicate' = 'added') => ({ pickedName: relativePath, status, relativePath, sha256: null, size: 1, reason: null });
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en} timeZone="UTC">{children}</IntlProvider>;

let folder = 0;
let rootPath = '';
beforeEach(() => {
  rootPath = `/folder-${folder += 1}`;
  bridge.undo.mockReset();
});

function offered(canTakeBack = true) {
  const toast = { show: vi.fn(() => ''), dismiss: vi.fn() };
  const onTaking = vi.fn();
  const refresh = vi.fn(async () => undefined);
  const hook = renderHook(
    ({ can }) => useTakeBackImport({ rootPath, copyScope: rootPath, canTakeBack: () => can, refresh, onTaking, t: useTranslations('library'), toast }),
    { wrapper, initialProps: { can: canTakeBack } },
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
  expect(toast.dismiss).not.toHaveBeenCalled();
  rerender({ can: false });
  expect(result.current.offer).toBeNull();
  expect(toast.dismiss).toHaveBeenCalledWith(IMPORT_OFFER);
});

it('keeps the offer when nothing was tried', async () => {
  rememberImport(rootPath, 'a', [row('sources/a.txt')]);
  bridge.undo.mockRejectedValue('import-already-running');
  const { result, toast } = offered();
  act(() => result.current.offer!.press());
  await waitFor(() => expect(toast.show).toHaveBeenCalledWith(words.takeBackBusy, 'error'));
  expect(result.current.offer).not.toBeNull();
});
