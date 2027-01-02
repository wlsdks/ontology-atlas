import { useEffect, useRef, useState } from 'react';

import { harnessReportOf, leavesGuidesOut, type HarnessReport, type HarnessScanProgress } from '@/entities/agent-files';
import { codedFailure, failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { ProjectSourceBindings } from '@/shared/lib/project-source/project-source-protocol';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';
import { scanAgentFiles, scanOwnAgentFiles } from '@/shared/lib/project-source/tauri-agent-file-scan';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * Scans only in the installed app: the browser's File System Access API cannot see dot
 * directories, where the harness lives. The app scans the connected project source, and leaves an
 * ontology folder inside the checkout out of its own folders. A map that has recorded no code folder
 * is read for the agent files of its own folder.
 */

export type HarnessReportState =
  | { status: 'unsupported' }
  /** `goneProject` had a code folder that is not on the disk any more. */
  | { status: 'no-source'; goneProject: string | null }
  | { status: 'loading'; sourceRoot: string; progress: HarnessScanProgress | null }
  /**
   * `sourceRoot` and `projectSlug` are `''` for a map that has no connection: the code opened with it,
   * or, where `isOwnFolder`, the opened folder's own files.
   */
  | { status: 'ready'; sourceRoot: string; projectSlug: string; isOwnFolder: boolean; report: HarnessReport }
  /** `projectSlug` is whose connection was read, `''` when none was resolved. */
  | { status: 'failed'; sourceRoot: string; projectSlug: string; code: string | null; message: string };

/**
 * The app's answer for a map with no connection that has no folder it may read, as no project was opened.
 * The way to connect a code folder stands there.
 */
const NOTHING_TO_READ = 'harness-no-opened-project';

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
  isOfOpenRepository: boolean;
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
  let isOfOpenRepository = false;
  for (const projectSlug of projectSlugs) {
    const result = await readRecord(store.list(projectSlug));
    isOfOpenRepository ||= result.bindings.some((binding) => binding.isOfOpenRepository);
    bound.push({ projectSlug, roots: result.bindings.map((binding) => binding.rootPath) });
  }
  const distinct = [...new Set(bound.flatMap((entry) => entry.roots))];
  if (distinct.length !== 1) return null;
  const rootPath = distinct[0]!;
  const single = bound.find((entry) => entry.roots.length === 1);
  return single ? { projectSlug: single.projectSlug, rootPath, isOfOpenRepository } : null;
}

/** The first of these projects whose recorded code folder is not on the disk any more. */
function goneProjectOf({ gone }: ProjectSourceBindings, projectSlugs: readonly string[]): string | null {
  return projectSlugs.find((slug) => gone.some((record) => record.projectSlug === slug)) ?? null;
}

export async function goneSourceProject(
  handle: FileSystemDirectoryHandle,
  projectSlugs: readonly string[],
): Promise<string | null> {
  return goneProjectOf(await readRecord(createVaultFileProjectSourceStore(handle).read()), projectSlugs);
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

  const rereadAfterLook = useRef<(() => void) | null>(null);
  const seenLook = useRef(look);

  useEffect(() => {
    if (!supported || !handle) return;
    let cancelled = false;
    const commit = (state: HarnessReportState, scanned: string | null = null) => {
      if (cancelled) return;
      setSnapshot((held) => {
        const isHeld = held?.state.status === 'ready' && held.handle === handle && held.slugKey === slugKey && held.reloadNonce === reloadNonce;
        if (isHeld && (state.status === 'loading' || (scanned !== null && scanned === held.scanned))) return held;
        return { handle, slugKey, reloadNonce, state, scanned };
      });
    };
    const read = async () => {
      /* Progress comes over its own channel, so its last message can land after the scan's answer. */
      let answered = false;
      let sourceRoot = '';
      let projectSlug = '';
      try {
        const slugs = slugKey ? slugKey.split('\0') : [];
        const binding = await resolveSourceBinding(handle, slugs);
        // Also refuses a record nobody can read, which is not a folder without one.
        const record = binding ? null : await readRecord(createVaultFileProjectSourceStore(handle).read());
        const isOwnFolder = record?.status === 'missing' && slugs.length > 0;
        if (record && slugs.length > 0 && !isOwnFolder) {
          commit({ status: 'no-source', goneProject: goneProjectOf(record, slugs) });
          return;
        }
        if (binding) ({ rootPath: sourceRoot, projectSlug } = binding);
        if (cancelled) return;
        commit({ status: 'loading', sourceRoot, progress: null });
        const vaultRoot = getTauriVaultRootPath(handle) ?? '';
        const onProgress = (progress: HarnessScanProgress) => {
          if (!answered) commit({ status: 'loading', sourceRoot, progress });
        };
        const scan = isOwnFolder ? await scanOwnAgentFiles(vaultRoot, onProgress) : await scanAgentFiles(vaultRoot, binding?.projectSlug ?? null, onProgress);
        answered = true;
        const report = harnessReportOf(scan);
        if (isOwnFolder && report.analysis.records.length === 0 && !leavesGuidesOut(report)) {
          commit({ status: 'no-source', goneProject: null });
          return;
        }
        commit({ status: 'ready', sourceRoot, projectSlug, isOwnFolder, report }, JSON.stringify([sourceRoot, projectSlug, scan]));
      } catch (error) {
        answered = true;
        if (failureCodeOf(error) === NOTHING_TO_READ && projectSlug === '') {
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
    };
    /* One scan at a time: on a slow disk every look would otherwise start another beside it. */
    let isReading = false;
    let isAskedAgain = false;
    const reread = () => {
      if (cancelled) return;
      isAskedAgain = isReading;
      if (isReading) return;
      isReading = true;
      void read().finally(() => {
        isReading = false;
        if (isAskedAgain) reread();
      });
    };
    rereadAfterLook.current = reread;
    reread();
    return () => {
      cancelled = true;
      rereadAfterLook.current = null;
    };
  }, [supported, handle, slugKey, reloadNonce]);

  useEffect(() => {
    if (seenLook.current === look) return;
    seenLook.current = look;
    rereadAfterLook.current?.();
  }, [look]);

  if (!supported || !handle) return { status: 'unsupported' };
  const matchesCurrentRequest =
    snapshot?.handle === handle &&
    snapshot.slugKey === slugKey &&
    snapshot.reloadNonce === reloadNonce;
  return matchesCurrentRequest
    ? snapshot.state
    : { status: 'loading', sourceRoot: '', progress: null };
}
