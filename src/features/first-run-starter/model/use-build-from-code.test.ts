import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OpenedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';

const found = vi.hoisted(() => ({ byPath: {} as Record<string, OpenedFolder> }));

vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPickedFolder: async (path: string) => {
    if (!found.byPath[path]) throw new Error('folder-unreadable');
    return found.byPath[path];
  },
}));
const ensureChild = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  ensureTauriChildDirectory: ensureChild,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => ({
  createTauriVaultHandle: (path: string, name?: string) => ({ kind: 'directory', name: name ?? path.split('/').at(-1) }),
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

const CODE: OpenedFolder = { projectRoot: null, map: null, mapElsewhere: null, holdsConcepts: false, isCode: true, atlasTaken: false };

const renderBuild = () => renderHook(() => useBuildFromCode(deps), {
  wrapper: ({ children }: { children: ReactNode }) => createElement(IntlProvider, koreanScreen(children)),
});

beforeEach(() => {
  found.byPath = {};
  vi.clearAllMocks();
});

async function offered(path: string, folder: OpenedFolder) {
  found.byPath[path] = folder;
  const { result } = renderBuild();
  await act(async () => {
    await result.current.offerProject(path);
  });
  const offer = { ...result.current };
  await act(async () => {
    await result.current.confirm();
  });
  return offer;
}

describe('offering a code folder', () => {
  it('makes the map inside a project that is itself named atlas', async () => {
    const offer = await offered('/Users/dana/atlas', CODE);
    expect(offer.location?.vaultRoot).toBe('/Users/dana/atlas/atlas');
  });

  it('refuses to create in an atlas folder that holds something else, which opening would show as an empty map', async () => {
    const offer = await offered('/Users/dana/shop', { ...CODE, atlasTaken: true });
    expect(offer.atlasTaken).toBe(true);
    expect(offer.reusesExisting).toBe(false);
    expect(deps.openRecord).not.toHaveBeenCalled();
  });

  it('names the map it creates after the project, so the rail and recent folders do not all say atlas', async () => {
    await offered('/Users/dana/shop', CODE);
    expect(ensureChild).toHaveBeenCalledWith('/Users/dana/shop', 'atlas');
    expect(deps.openRecord).toHaveBeenCalledWith(expect.objectContaining({ name: 'shop', handle: expect.objectContaining({ name: 'shop' }), desktopRootPath: '/Users/dana/shop/atlas' }), { picked: '/Users/dana/shop' });
  });

  it('goes on in the map the project keeps in docs/ontology and makes no second one', async () => {
    const offer = await offered('/Users/dana/shop', { ...CODE, map: 'docs/ontology' });
    expect(offer.reusesExisting).toBe(true);
    expect(ensureChild).not.toHaveBeenCalled();
    expect(deps.openRecord).toHaveBeenCalledWith(expect.objectContaining({ name: 'shop', desktopRootPath: '/Users/dana/shop/docs/ontology' }), { picked: '/Users/dana/shop' });
  });

  it('asks no agent for a first map of a project whose map holds concepts, wherever it stands', async () => {
    await offered('/Users/dana/shop', { ...CODE, map: 'docs/ontology', holdsConcepts: true });
    await offered('/Users/dana/pay', { ...CODE, map: 'atlas', holdsConcepts: true });
    expect(deps.openRecord).toHaveBeenCalledTimes(2);
    expect(deps.handoff).not.toHaveBeenCalled();
  });

  it('opens a map found under a name of its own, makes no second one and asks no agent for a first map', async () => {
    const offer = await offered('/Users/dana/shop', { ...CODE, mapElsewhere: 'docs-map', holdsConcepts: true, atlasTaken: true });
    expect(offer).toMatchObject({ reusesExisting: true, holdsConcepts: true, atlasTaken: false });
    expect(ensureChild).not.toHaveBeenCalled();
    expect(deps.openRecord).toHaveBeenCalledWith(expect.objectContaining({ desktopRootPath: '/Users/dana/shop/docs-map' }), { picked: '/Users/dana/shop' });
    expect(deps.handoff).not.toHaveBeenCalled();
  });

  it('reads the project around a map that was picked by itself', async () => {
    const offer = await offered('/Users/dana/shop/docs/ontology', { ...CODE, map: '', isCode: false });
    expect(offer.location?.projectRoot).toBe('/Users/dana/shop');
    expect(deps.handoff).toHaveBeenCalledWith(expect.objectContaining({ projectRoot: '/Users/dana/shop', vaultRoot: '/Users/dana/shop/docs/ontology' }));
  });
});

it('comes back to the question when the window for another folder is cancelled', async () => {
  found.byPath['/Users/dana/shop'] = { ...CODE, atlasTaken: true };
  const { result } = renderBuild();
  await act(async () => { await result.current.offerProject('/Users/dana/shop'); });
  await act(async () => { await result.current.chooseProject(); });
  expect(result.current.stage).toBe('confirm');
  expect(result.current.atlasTaken).toBe(true);
});

it('opens the project itself, unchanged and with no agent started, when its atlas folder is taken', async () => {
  found.byPath['/Users/dana/shop'] = { ...CODE, atlasTaken: true };
  const { result } = renderBuild();
  await act(async () => { await result.current.offerProject('/Users/dana/shop'); });
  await act(async () => { await result.current.openAsIs(); });
  expect(deps.openRecord).toHaveBeenCalledWith(expect.objectContaining({ desktopRootPath: '/Users/dana/shop' }), { picked: '/Users/dana/shop' });
  expect(ensureChild).not.toHaveBeenCalled();
  expect(deps.handoff).not.toHaveBeenCalled();
});

it('titles the system folder window in the language of the screen', async () => {
  const { result } = renderBuild();
  await act(async () => {
    await result.current.chooseProject();
  });
  expect(pick).toHaveBeenCalledWith(expect.stringMatching(/\p{Script=Hangul}/u));
});
