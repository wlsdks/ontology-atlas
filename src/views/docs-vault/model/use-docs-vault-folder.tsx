import { useCallback, useEffect, useMemo } from 'react';
import { useLocalVault } from '@/entities/vault-session';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { AppSettingsMenu } from '@/widgets/app-settings-menu';
import { useNavRailSettingsSlot } from '@/widgets/app-nav-rail';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import {
  DOGFOOD_VAULT_PATH,
  DOGFOOD_VAULT_PATH_CANDIDATES,
  hasDogfoodVaultPath,
  resolveDogfoodVaultPath,
} from '../lib/vault-source/dogfood-vault-path';
import {
  shouldShowDesktopVaultWelcome,
  shouldShowDogfoodVaultHint,
  shouldSwitchToDogfoodVault,
} from '../lib/persistence';
import { useDocsVaultPersistence } from '../lib/vault-source/use-docs-vault-persistence';
import type { useDocsVaultAddress } from './use-docs-vault-url';
import type { useVaultManifest } from './use-vault-manifest';

/**
 * The folder this screen reads: its recents and pins, whether the folder chooser stands in for the
 * documents, and the dogfood hand-off. The screen has no other source of documents.
 */
export function useDocsVaultFolder({
  address,
  vault,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: Pick<ReturnType<typeof useVaultManifest>, 'listsSettled' | 'addressSettled'>;
}) {
  const { queryDogfood } = address;
  const localVault = useLocalVault('example', 'handle', 'isReloadingSameVault', 'manifest', 'restoreAttempted', 'status');
  const navRailSettingsSlot = useMemo(
    () => <AppSettingsMenu mode="local" triggerVariant="rail-tile" />,
    [],
  );
  useNavRailSettingsSlot(navRailSettingsSlot);

  const localVaultStatus = localVault.status;
  const localVaultRestoreAttempted = localVault.restoreAttempted;
  const openRecentLocalVault = localVault.openRecent;
  const localVaultRootPath = localVault.handle
    ? getTauriVaultRootPath(localVault.handle) ?? localVault.handle.name ?? null
    : null;
  const handleOpenDogfoodVault = useCallback(() => {
    const now = Date.now();
    void resolveDogfoodVaultPath().then((rootPath) => {
      const handle = createTauriVaultHandle(rootPath);
      const record: LocalFsHandleRecord = {
        id: rootPath,
        handle,
        desktopRootPath: rootPath,
        name: handle.name,
        createdAt: now,
        lastAccessedAt: now,
      };
      return openRecentLocalVault(record);
    });
  }, [openRecentLocalVault]);

  useEffect(() => {
    // A build with no configured path does nothing rather than open a path that does not exist.
    if (
      hasDogfoodVaultPath() &&
      shouldSwitchToDogfoodVault({
        dogfood: queryDogfood,
        localVaultStatus,
        currentRootPath: localVaultRootPath,
        dogfoodRootPath: DOGFOOD_VAULT_PATH,
        dogfoodRootPaths: DOGFOOD_VAULT_PATH_CANDIDATES,
      })
    ) {
      handleOpenDogfoodVault();
    }
  }, [handleOpenDogfoodVault, localVaultRootPath, localVaultStatus, queryDogfood]);

  const {
    recentKey,
    recentSlugs,
    setRecentSlugs,
    pinnedSlugs,
    setPinnedSlugs,
    pinnedSet,
    togglePin: handleTogglePin,
    rememberRecent,
  } = useDocsVaultPersistence({ localVault, stored: !localVault.example });

  /**
   * One predicate for scope-switch cleanup, the missing-document banner and default selection:
   * any earlier decision mistakes the window before the remembered folder is read for reality.
   */
  const localSourceReady = localVaultStatus === 'loaded' || localVault.isReloadingSameVault;
  const showDesktopWelcome = shouldShowDesktopVaultWelcome({
    localVaultStatus,
    hasLocalManifest: Boolean(localVault.manifest),
  });
  const folderSettled =
    (localVaultRestoreAttempted || Boolean(localVault.manifest)) &&
    (showDesktopWelcome || (localSourceReady && vault.listsSettled));
  const vaultScopeSettled = folderSettled && vault.addressSettled;

  const showDogfoodHint =
    hasDogfoodVaultPath() &&
    shouldShowDogfoodVaultHint({
      dogfood: queryDogfood,
      hasLocalManifest: Boolean(localVault.manifest),
    });
  const isLocalSourceLoaded = localVault.status === 'loaded' && Boolean(localVault.manifest);

  return {
    /** False for the read-only example: nothing it opens is remembered past this screen. */
    stored: !localVault.example,
    recentKey,
    rememberRecent,
    recentSlugs,
    setRecentSlugs,
    pinnedSlugs,
    setPinnedSlugs,
    pinnedSet,
    handleTogglePin,
    showDesktopWelcome,
    folderSettled,
    vaultScopeSettled,
    handleOpenDogfoodVault,
    showDogfoodHint,
    isLocalSourceLoaded,
  };
}
