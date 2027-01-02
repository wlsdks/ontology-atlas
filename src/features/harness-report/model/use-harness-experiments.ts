import { useCallback, useEffect, useState } from 'react';

import { failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';
import {
  readHarnessExperiments,
  readHarnessExperimentText,
  type ExperimentRecords,
  type ExperimentText,
} from '@/shared/lib/project-source/tauri-harness-experiments';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { resolveSourceBinding } from './use-harness-report';

/** A list that was read, kept on screen while a later read runs or after it fails. */
export interface HeldExperiments {
  list: ExperimentRecords;
  readAtMs: number;
}

export type HarnessExperimentsState =
  /** Not the app, no folder, or no one repository connected: nothing is read. */
  | { status: 'off' }
  | { status: 'reading'; held: HeldExperiments | null }
  | ({ status: 'ready' } & HeldExperiments)
  | { status: 'failed'; code: string | null; reason: string; held: HeldExperiments | null };

export interface HarnessExperiments {
  state: HarnessExperimentsState;
  /** At least one record is declared, readable or not, or may be, in the list on screen: the tab is drawn. */
  drawn: boolean;
  /** The selected record's text; `null` while no repository is read. */
  readText: ((file: string) => Promise<ExperimentText>) | null;
}

interface Snapshot {
  key: string;
  state: HarnessExperimentsState;
  target: { vaultRoot: string; projectSlug: string } | null;
}

/** Whether a list holds any declared record, or a file that may be one and is only in the cloud. */
export function declaresAny(list: ExperimentRecords): boolean {
  return list.records.length > 0 || list.notRead.length > 0 || list.inTheCloud > 0;
}

export function heldList(state: HarnessExperimentsState): HeldExperiments | null {
  if (state.status === 'ready') return state;
  if (state.status === 'off') return null;
  return state.held;
}

/**
 * Harness › Experiments' read of the connected repository, beside the scan the other tabs read and
 * never waiting on it. Each `reloadNonce` reads again; the last list read stays while a later read
 * runs or fails, so a failure says what failed above the list it had.
 */
export function useHarnessExperiments(
  handle: FileSystemDirectoryHandle | null,
  projectSlugs: readonly string[],
  reloadNonce = 0,
): HarnessExperiments {
  const slugKey = projectSlugs.join('\0');
  const vaultRoot = handle ? (getTauriVaultRootPath(handle) ?? null) : null;
  const key = vaultRoot === null ? '' : `${vaultRoot}\0${slugKey}`;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (!handle || vaultRoot === null) return undefined;
    let cancelled = false;
    /* A later read starts from the list this folder's last one left. */
    const commit = (next: (held: HeldExperiments | null) => HarnessExperimentsState, target: Snapshot['target']) => {
      if (cancelled) return;
      setSnapshot((previous) => ({ key, target, state: next(previous?.key === key ? heldList(previous.state) : null) }));
    };
    void (async () => {
      let target: Snapshot['target'] = null;
      try {
        const binding = await resolveSourceBinding(handle, slugKey ? slugKey.split('\0') : []);
        if (cancelled) return;
        if (!binding) {
          commit(() => ({ status: 'off' }), null);
          return;
        }
        target = { vaultRoot, projectSlug: binding.projectSlug };
        commit((held) => ({ status: 'reading', held }), target);
        const list = await readHarnessExperiments(vaultRoot, binding.projectSlug);
        commit(() => ({ status: 'ready', list, readAtMs: Date.now() }), target);
      } catch (error) {
        const reason = failureDetailOf(error) ?? failureCodeOf(error) ?? String(error);
        commit((held) => ({ status: 'failed', code: failureCodeOf(error), reason, held }), target);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handle, vaultRoot, slugKey, key, reloadNonce]);

  const current = snapshot?.key === key ? snapshot : null;
  const target = current?.target ?? null;
  const readText = useCallback(
    (file: string) => (target ? readHarnessExperimentText(target.vaultRoot, target.projectSlug, file) : Promise.reject(new Error('no repository'))),
    [target],
  );
  if (!handle || vaultRoot === null) return { state: { status: 'off' }, drawn: false, readText: null };
  const state: HarnessExperimentsState = current?.state ?? { status: 'reading', held: null };
  const shown = heldList(state);
  return { state, drawn: shown !== null && declaresAny(shown.list), readText: target ? readText : null };
}
