import { useEffect, useState } from 'react';

import { harnessReportOf, type HarnessReport, type HarnessScanProgress } from '@/entities/agent-files';
import { failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';
import { scanAgentFiles } from '@/shared/lib/project-source/tauri-agent-file-scan';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * Scans only in the installed app: the browser's File System Access API cannot see dot
 * directories, where the harness lives. The app scans the connected project source, not the
 * ontology folder, and leaves an ontology folder inside the checkout out of its own folders.
 */

export type HarnessReportState =
  | { status: 'unsupported' }
  /** `goneProject` had a code folder that is not on the disk any more. */
  | { status: 'no-source'; goneProject: string | null }
  | { status: 'loading'; sourceRoot: string; progress: HarnessScanProgress | null }
  | { status: 'ready'; sourceRoot: string; projectSlug: string; report: HarnessReport }
  /** `projectSlug` is whose connection was read, `''` when none was resolved. */
  | { status: 'failed'; sourceRoot: string; projectSlug: string; code: string | null; message: string };

interface HarnessReportSnapshot {
  handle: FileSystemDirectoryHandle;
  slugKey: string;
  reloadNonce: number;
  state: HarnessReportState;
}

export interface SourceBinding {
  projectSlug: string;
  rootPath: string;
}

/** The one project source bound to this folder; several distinct roots return `null`, not a guess. */
export async function resolveSourceBinding(
  handle: FileSystemDirectoryHandle,
  projectSlugs: readonly string[],
): Promise<SourceBinding | null> {
  const store = createVaultFileProjectSourceStore(handle);
  const bound: Array<{ projectSlug: string; roots: string[] }> = [];
  for (const projectSlug of projectSlugs) {
    const result = await store.list(projectSlug);
    if (result.status !== 'ok') continue;
    bound.push({ projectSlug, roots: result.bindings.map((binding) => binding.rootPath) });
  }
  const distinct = [...new Set(bound.flatMap((entry) => entry.roots))];
  if (distinct.length !== 1) return null;
  const rootPath = distinct[0]!;
  const single = bound.find((entry) => entry.roots.length === 1);
  return single ? { projectSlug: single.projectSlug, rootPath } : null;
}

/** The first of these projects whose recorded code folder is not on the disk any more. */
export async function goneSourceProject(
  handle: FileSystemDirectoryHandle,
  projectSlugs: readonly string[],
): Promise<string | null> {
  const { gone } = await createVaultFileProjectSourceStore(handle).read();
  return projectSlugs.find((slug) => gone.some((record) => record.projectSlug === slug)) ?? null;
}

export function useHarnessReport(
  handle: FileSystemDirectoryHandle | null,
  projectSlugs: readonly string[],
  reloadNonce = 0,
): HarnessReportState {
  const [snapshot, setSnapshot] = useState<HarnessReportSnapshot | null>(null);
  const slugKey = projectSlugs.join('\0');
  /* The gate is computed in render and demotes the return value, avoiding a setState cascade. */
  const supported = !!handle && !!getTauriVaultRootPath(handle);

  useEffect(() => {
    if (!supported || !handle) return;
    let cancelled = false;
    /* Progress comes over its own channel, so its last message can land after the scan's answer. */
    let answered = false;
    const commit = (state: HarnessReportState) => {
      if (!cancelled) setSnapshot({ handle, slugKey, reloadNonce, state });
    };
    void (async () => {
      let sourceRoot = '';
      let projectSlug = '';
      try {
        const slugs = slugKey ? slugKey.split('\0') : [];
        const binding = await resolveSourceBinding(handle, slugs);
        if (!binding) {
          commit({ status: 'no-source', goneProject: await goneSourceProject(handle, slugs) });
          return;
        }
        ({ rootPath: sourceRoot, projectSlug } = binding);
        if (cancelled) return;
        commit({ status: 'loading', sourceRoot, progress: null });
        const vaultRoot = getTauriVaultRootPath(handle) ?? '';
        const scan = await scanAgentFiles(vaultRoot, binding.projectSlug, (progress) => {
          if (!answered) commit({ status: 'loading', sourceRoot, progress });
        });
        answered = true;
        commit({ status: 'ready', sourceRoot, projectSlug, report: harnessReportOf(scan) });
      } catch (error) {
        answered = true;
        commit({
          status: 'failed',
          sourceRoot,
          projectSlug,
          code: failureCodeOf(error),
          message: failureDetailOf(error) ?? String(error),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supported, handle, slugKey, reloadNonce]);

  if (!supported || !handle) return { status: 'unsupported' };
  const matchesCurrentRequest =
    snapshot?.handle === handle &&
    snapshot.slugKey === slugKey &&
    snapshot.reloadNonce === reloadNonce;
  return matchesCurrentRequest
    ? snapshot.state
    : { status: 'loading', sourceRoot: '', progress: null };
}
