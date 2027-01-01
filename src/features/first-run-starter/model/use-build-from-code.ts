import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { CURRENT_LOCAL_FS_HANDLE_ID, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { moveFolderDraft } from '@/shared/lib/agent-chat/chat-drafts';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { readPickedFolder } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { ensureTauriChildDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { pickTauriVaultDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { projectAroundMap } from '@/shared/lib/vault-folder/project-vault-dir';

import { PROJECT_VAULT_DIR, projectVaultLocation, type ProjectVaultLocation } from './project-vault-location';

/** Nothing is created until `confirm` runs from a screen that showed `location.displayPath` (`local-first.md`). An existing map is reused and reported, never overwritten. */
type BuildFromCodeStage = 'idle' | 'choosing' | 'confirm' | 'creating';

export interface BuildFromCodeState {
  stage: BuildFromCodeStage;
  /** The screen must render `displayPath` before offering `confirm`. */
  location: ProjectVaultLocation | null;
  /** The folder chosen in the picker, which is the map itself when one was picked. */
  picked: string | null;
  reusesExisting: boolean;
  /** The map found holds concepts already, so no agent is asked for a first map. */
  holdsConcepts: boolean;
  /** An `atlas/` there holds something that is no map, so none can be made in it. */
  atlasTaken: boolean;
  errorText: string | null;
}

export interface BuildFromCodeDeps {
  openRecord: (record: LocalFsHandleRecord, options: { picked: string | null }) => Promise<unknown>;
  /** Called with the project root, never the vault. */
  handoff: (location: ProjectVaultLocation) => void;
}

const IDLE: BuildFromCodeState = {
  stage: 'idle',
  location: null,
  picked: null,
  reusesExisting: false,
  holdsConcepts: false,
  atlasTaken: false,
  errorText: null,
};

export function useBuildFromCode({ openRecord, handoff }: BuildFromCodeDeps) {
  const t = useTranslations('firstRunStarter');
  const [state, setState] = useState<BuildFromCodeState>(IDLE);

  const reset = useCallback(() => setState(IDLE), []);

  /** Shows the confirm for a folder already chosen, by what Rust read in it (`picked_folder.rs`). */
  const offerProject = useCallback(async (picked: string | null) => {
    // Reading needs no consent.
    // eslint-disable-next-line no-restricted-syntax -- confirm still shows the path, and the create below reports a permission problem
    const folder = picked ? await readPickedFolder(picked).catch(() => null) : null;
    const elsewhere = folder?.mapElsewhere ?? null;
    const map = folder?.map ?? elsewhere;
    // The map itself was picked, so the code is the project it stands in.
    const project = picked && map === '' && !folder?.isCode ? projectAroundMap(picked) : null;
    const location = projectVaultLocation(picked, map ?? undefined);
    if (!location) {
      setState({ ...IDLE, errorText: '' });
      return;
    }
    setState({
      stage: 'confirm',
      location: project ? { ...location, projectRoot: project } : location,
      picked,
      reusesExisting: map !== null,
      holdsConcepts: folder?.holdsConcepts ?? false,
      atlasTaken: map === null && folder?.atlasTaken === true,
      errorText: null,
    });
  }, []);

  const chooseProject = useCallback(async () => {
    // A question already on screen stays behind the system window, so cancelling comes back to it.
    const before = state.location === null ? IDLE : state;
    setState({ ...before, stage: 'choosing', errorText: null });
    try {
      // Not the title for opening a folder: the person has no ontology folder in this flow.
      const handle = await pickTauriVaultDirectory(t('projectPickerTitle'));
      if (!handle) {
        setState(before);
        return;
      }
      await offerProject(getTauriVaultRootPath(handle) ?? null);
    } catch (error) {
      setState({ ...IDLE, errorText: failureCodeOrEmpty(error) });
    }
  }, [state, offerProject, t]);

  /** Reachable only from `confirm`. */
  const confirm = useCallback(async () => {
    const location = state.location;
    if (!location || state.stage !== 'confirm' || state.atlasTaken) return;
    setState((s) => ({ ...s, stage: 'creating', errorText: null }));
    let takeWordsBack = () => {};
    try {
      if (!state.reusesExisting) await ensureTauriChildDirectory(location.projectRoot, PROJECT_VAULT_DIR);
      const now = Date.now();
      const name = projectFolderName(location);
      takeWordsBack = moveFolderDraft(location.projectRoot, location.vaultRoot);
      await openRecord({
        id: CURRENT_LOCAL_FS_HANDLE_ID,
        handle: createTauriVaultHandle(location.vaultRoot, name),
        desktopRootPath: location.vaultRoot,
        name,
        createdAt: now,
        lastAccessedAt: now,
      }, { picked: state.picked });
      if (!state.holdsConcepts) handoff(location);
      setState(IDLE);
    } catch (error) {
      takeWordsBack();
      // Staying on `confirm` keeps the path and button, so a fixable failure is one press from retry.
      setState((s) => ({ ...s, stage: 'confirm', errorText: failureCodeOrEmpty(error) }));
    }
  }, [state.location, state.picked, state.stage, state.reusesExisting, state.holdsConcepts, state.atlasTaken, openRecord, handoff]);

  /** Opens the project folder itself, unchanged: a docs site, or a folder whose `atlas` holds something else. */
  const openAsIs = useCallback(async () => {
    const projectRoot = state.location?.projectRoot;
    if (!projectRoot || state.stage !== 'confirm') return;
    setState(IDLE);
    const now = Date.now();
    const handle = createTauriVaultHandle(projectRoot);
    await openRecord({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle,
      desktopRootPath: projectRoot,
      name: handle.name,
      createdAt: now,
      lastAccessedAt: now,
    }, { picked: state.picked });
  }, [state.location, state.picked, state.stage, openRecord]);

  return { ...state, chooseProject, offerProject, confirm, openAsIs, reset };
}

/** Never the thrown English, which cannot know the reader's language. */
function failureCodeOrEmpty(error: unknown): string {
  return failureCodeOf(error) ?? '';
}

/** The project's own folder name, which every map made inside a code project would otherwise share as `atlas`. */
export function projectFolderName({ projectRoot }: ProjectVaultLocation): string {
  return projectRoot.split(/[\\/]+/).filter(Boolean).at(-1) ?? PROJECT_VAULT_DIR;
}
