import { useCallback, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useLocalVault, useVaultCreateFlow } from '@/entities/vault-session';
import {
  FIRST_RUN_STARTER_DISMISSED_KEY,
  readFirstRunStarterDismissed,
  writeFirstRunStarterDismissed,
} from './first-run-starter-dismiss';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import { deniedFolderName } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { buildFromCodePrompt } from './build-from-code-prompt';
import type { ProjectVaultLocation } from './project-vault-location';
import { useBuildFromCode } from './use-build-from-code';
import { useFirstRunNoFolderSettled } from './use-first-run-no-folder-settled';
import { removeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

/** `visible` needs `useFirstRunNoFolderSettled()` and `!dismissed`. Escape is registered in the capture phase so `preventDefault()` stops the bubble-phase `topology-esc-ladder` in `HomePage.tsx`. */
export function useFirstRunStarter({ mapSelectionActive = false }: { mapSelectionActive?: boolean } = {}) {
  const vault = useLocalVault('errorCode', 'errorMessage', 'handle', 'status');
  const locale = useLocale();
  const noFolderSettled = useFirstRunNoFolderSettled();
  const [dismissed, setDismissed] = useState(() => readFirstRunStarterDismissed());
  const { handleCreate, scaffolding, actionError, setActionError } =
    useVaultCreateFlow(vault, locale);

  const visible = noFolderSettled && !dismissed;

  const dismiss = useCallback(() => {
    writeFirstRunStarterDismissed();
    setDismissed(true);
  }, []);

  const undismiss = useCallback(() => {
    removeStoredText(FIRST_RUN_STARTER_DISMISSED_KEY, 'session');
    setDismissed(false);
  }, []);

  const openFolder = useCallback(async () => {
    setActionError(null);
    await vault.open();
  }, [vault, setActionError]);

  /** The app never calls MCP, so the door hands the analysis to the agent; the map goes inside the project at `<project>/atlas`, so the flow shows the exact path and waits before writing. */
  const build = useBuildFromCode({
    openRecord: vault.openRecent,
    handoff: useCallback((location: ProjectVaultLocation) => {
      requestAgentChat(null, buildFromCodePrompt(location.projectRoot, null, location.vaultRoot, locale));
    }, [locale]),
  });

  const busy =
    vault.status === 'opening' || vault.status === 'loading' || scaffolding;
  /** Codes that leave `errorMessage` null or carry only an errno still map to a sentence. */
  const t = useTranslations('firstRunStarter');
  const failureSentence = useFailureSentence();
  const failure: FailureCopy | null =
    actionError !== null
      ? failureSentence(actionError, t('errorFallback'))
      : vault.status === 'error'
        ? vault.errorCode === 'root-rejected'
          ? { sentence: t('errorRootRejected'), detail: null }
          : vault.errorCode === 'grant-needed'
            ? { sentence: t('errorGrantNeeded'), detail: null }
            : vault.errorCode === 'newer-grants'
            ? { sentence: t('errorNewerGrants'), detail: null }
            : vault.errorCode === 'path-missing'
            ? { sentence: t('errorPathMissing'), detail: null }
            : vault.errorCode === 'permission-denied'
              // The OS refused; a retry gives the same refusal, so name the folder and the setting.
              ? {
                  sentence: t('errorPermissionDenied', {
                    folder:
                      deniedFolderName(
                        vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null,
                      ) ?? t('errorPermissionDeniedThisFolder'),
                  }),
                  detail: vault.errorMessage,
                }
              /* `access-failed` carries a cause string: the shared lookup recognises OS signatures, and anything else falls back to this card's sentence with the English on `detail`. */
              : failureSentence(vault.errorMessage, t('errorFallback'))
        : null;
  const errorText = failure?.sentence ?? null;
  const errorDetail = failure?.detail ?? null;

  // Escape belongs first to a map selection or an edge panel.
  useScreenEscape(visible && !mapSelectionActive, () => {
    if (document.querySelector('[data-testid="map-edge-panel"]') !== null) return false;
    dismiss();
    return true;
  });

  return {
    visible,
    dismissed,
    noFolderSettled,
    dismiss,
    undismiss,
    openFolder,
    /** The screen must render `build.location` before `confirm`. */
    build,
    createVault: handleCreate,
    busy,
    scaffolding,
    /** Always the reader's language, never a thrown message. */
    errorText,
    errorDetail,
  };
}
