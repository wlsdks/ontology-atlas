import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listings = vi.hoisted(() => ({ byPath: {} as Record<string, string[]> }));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  listTauriDirectoryNames: async (path: string) => listings.byPath[path] ?? [],
  ensureTauriChildDirectory: vi.fn(async () => undefined),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => ({
  createTauriVaultHandle: (path: string) => ({ kind: 'directory', name: path.split('/').at(-1) }),
}));

const pick = vi.hoisted(() => vi.fn(async (_title: string) => null));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pickTauriVaultDirectory: pick,
}));

import ko from '../../../../messages/ko.json';
import { useBuildFromCode } from './use-build-from-code';

const deps = { openRecord: vi.fn(async () => undefined), handoff: vi.fn() };
/** The hook with the words of a Korean screen. */
const koreanScreen = (children: ReactNode) => ({ locale: 'ko', messages: ko, timeZone: 'UTC', children });

const renderBuild = () => renderHook(() => useBuildFromCode(deps), {
  wrapper: ({ children }: { children: ReactNode }) => createElement(IntlProvider, koreanScreen(children)),
});

beforeEach(() => {
  listings.byPath = {};
});

describe('offering a code folder picked to open', () => {
  it('offers the atlas folder inside the folder as picked, even when the folder is itself named atlas', async () => {
    const { result } = renderBuild();
    await act(async () => {
      await result.current.offerProject('/Users/dana/atlas', { asPicked: true });
    });
    expect(result.current.location?.vaultRoot).toBe('/Users/dana/atlas/atlas');
    expect(result.current.pickedMapFolder).toBe(false);
  });

  it('refuses to create when its atlas folder already holds code, which opening would show as an empty map', async () => {
    listings.byPath['/Users/dana/shop'] = ['package.json', 'atlas', 'src'];
    const { result } = renderBuild();
    await act(async () => {
      await result.current.offerProject('/Users/dana/shop', { asPicked: true });
    });
    expect(result.current.atlasHoldsCode).toBe(true);
    expect(result.current.reusesExisting).toBe(false);
    await act(async () => {
      await result.current.confirm();
    });
    expect(deps.openRecord).not.toHaveBeenCalled();
  });

  it('names the map it creates after the project, so the rail and recent folders do not all say atlas', async () => {
    listings.byPath['/Users/dana/shop'] = ['package.json', 'src'];
    const { result } = renderBuild();
    await act(async () => {
      await result.current.offerProject('/Users/dana/shop', { asPicked: true });
    });
    await act(async () => {
      await result.current.confirm();
    });
    expect(deps.openRecord).toHaveBeenCalledWith(expect.objectContaining({ name: 'shop', desktopRootPath: '/Users/dana/shop/atlas' }));
  });
});


it('titles the system folder window in the language of the screen', async () => {
  const { result } = renderBuild();
  await act(async () => {
    await result.current.chooseProject();
  });
  expect(pick).toHaveBeenCalledWith(expect.stringMatching(/\p{Script=Hangul}/u));
});
