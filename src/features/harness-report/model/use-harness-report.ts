import { useEffect, useState } from 'react';

import { harnessReportOf, type HarnessReport, type HarnessScanProgress } from '@/entities/agent-files';
import { codedFailure, failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { ProjectSourceBindings } from '@/shared/lib/project-source/project-source-protocol';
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
  /** `sourceRoot` and `projectSlug` are `''` for the code opened with a map that has no connection. */
  | { status: 'ready'; sourceRoot: string; projectSlug: string; report: HarnessReport }
  /** `projectSlug` is whose connection was read, `''` when none was resolved. */
  | { status: 'failed'; sourceRoot: string; projectSlug: string; code: string | null; message: string };

/** The app's answer for a map that stands in no project the person opened and is no code itself. */
const NO_OPENED_PROJECT = 'harness-no-opened-project';

interface HarnessReportSnapshot {
  handle: FileSystemDirectoryHandle;
  slugKey: string;
  reloadNonce: number;
  state: HarnessReportState;
  /** What the scan answered, so a look that finds the same files keeps the report as it is. */
  scanned: string | null;
}

export interface SourceBinding {
  projectSlug: string;
  rootPath: string;
}

/**
 * The connection record of a folder, or the code the app's own scan refuses an unreadable one with:
 * a damaged record, a newer Atlas's or one that could not be opened is not a folder without one.
 */
async function readRecord(answer: Promise<ProjectSourceBindings>): Promise<ProjectSourceBindings> {
  const record = await answer.catch((error: unknown) => {
    throw codedFailure('harness-binding-unreadable', failureDetailOf(error) ?? String(error));
  });
  if (record.status === 'ok' || record.status === 'missing') return record;
  throw codedFailure('harness-binding-unreadable', record.status);
}

/** The one project source bound to this folder; several distinct roots return `null`, not a guess. */
export async function resolveSourceBinding(
  handle: FileSystemDirectoryHandle,
  projectSlugs: readonly string[],
): Promise<SourceBinding | null> {
  const store = createVaultFileProjectSourceStore(handle);
  const bound: Array<{ projectSlug: string; roots: string[] }> = [];
  for (const projectSlug of projectSlugs) {
    const result = await readRecord(store.list(projectSlug));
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
  const { gone } = await readRecord(createVaultFileProjectSourceStore(handle).read());
  return projectSlugs.find((slug) => gone.some((record) => record.projectSlug === slug)) ?? null;
}

export function useHarnessReport(
  handle: FileSystemDirectoryHandle | null,
  projectSlugs: readonly string[],
  reloadNonce = 0,
): HarnessReportState {
  const [snapshot, setSnapshot] = useState<HarnessReportSnapshot | null>(null);
  const slugKey = projectSlugs.join('\0');
  /* An agent changes these files while the page stands open: a look reads them again, the last report standing until then. */
  const look = useGitLook();
  /* The gate is computed in render and demotes the return value, avoiding a setState cascade. */
  const supported = !!handle && !!getTauriVaultRootPath(handle);

  useEffect(() => {
    if (!supported || !handle) return;
    let cancelled = false;
    /* Progress comes over its own channel, so its last message can land after the scan's answer. */
    let answered = false;
    const commit = (state: HarnessReportState, scanned: string | null = null) => {
      if (cancelled) return;
      setSnapshot((held) => {
        const isHeld = held?.state.status === 'ready' && held.handle === handle && held.slugKey === slugKey && held.reloadNonce === reloadNonce;
        if (isHeld && (state.status === 'loading' || (scanned !== null && scanned === held.scanned))) return held;
        return { handle, slugKey, reloadNonce, state, scanned };
      });
    };
    void (async () => {
      let sourceRoot = '';
      let projectSlug = '';
      try {
        const slugs = slugKey ? slugKey.split('\0') : [];
        const binding = await resolveSourceBinding(handle, slugs);
        // Also refuses a record nobody can read, which is not a folder without one.
        const goneProject = binding ? null : await goneSourceProject(handle, slugs);
        if (!binding && slugs.length > 0) {
          commit({ status: 'no-source', goneProject });
          return;
        }
        if (binding) ({ rootPath: sourceRoot, projectSlug } = binding);
        if (cancelled) return;
        commit({ status: 'loading', sourceRoot, progress: null });
        const vaultRoot = getTauriVaultRootPath(handle) ?? '';
        const scan = await scanAgentFiles(vaultRoot, binding?.projectSlug ?? null, (progress) => {
          if (!answered) commit({ status: 'loading', sourceRoot, progress });
        });
        answered = true;
        commit({ status: 'ready', sourceRoot, projectSlug, report: harnessReportOf(scan) }, JSON.stringify([sourceRoot, projectSlug, scan]));
      } catch (error) {
        answered = true;
        if (failureCodeOf(error) === NO_OPENED_PROJECT) {
          commit({ status: 'no-source', goneProject: null });
          return;
        }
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
  }, [supported, handle, slugKey, reloadNonce, look]);

  if (!supported || !handle) return { status: 'unsupported' };
  const matchesCurrentRequest =
    snapshot?.handle === handle &&
    snapshot.slugKey === slugKey &&
    snapshot.reloadNonce === reloadNonce;
  return matchesCurrentRequest
    ? snapshot.state
    : { status: 'loading', sourceRoot: '', progress: null };
}
