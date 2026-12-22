import type {
  ProjectSourceBindings,
  ProjectSourceMeasurement,
  ProjectSourceReading,
  ProjectSourceScope,
  ProposedProjectSource,
} from '@/shared/lib/project-source/project-source-protocol';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { getTauriInvoke } from './tauri-vault-runtime';

/** One project of the open folder, asked of Rust. */
export interface ProjectSourceQuestion {
  vaultPath: string;
  projectSlug: string;
  scope: ProjectSourceScope;
}

async function ask<T>(command: string, args: Record<string, unknown>): Promise<T | null> {
  const invoke = getTauriInvoke();
  return invoke ? invoke<T | null>(command, args) : null;
}

export const readTauriProjectSourceBindings = (vaultPath: string) =>
  ask<ProjectSourceBindings>('read_project_source_bindings', { vaultPath });

export const readTauriProjectSource = (question: ProjectSourceQuestion) =>
  ask<ProjectSourceReading>('read_project_source', { ...question });

export const proposeTauriProjectSource = (question: ProjectSourceQuestion) =>
  ask<ProposedProjectSource>('propose_project_source', { ...question });

/** Measures `rootPath`, or the folder the project is already bound to, and stores the receipt. */
export async function measureTauriProjectSource(question: ProjectSourceQuestion & { rootPath: string | null }): Promise<ProjectSourceMeasurement | null> {
  const measured = await ask<ProjectSourceMeasurement>('measure_project_source', { ...question });
  // The connected folder is where cited code is looked for, and connecting it moves no revision of the map.
  lookAtGitAgain();
  return measured;
}

export interface ProjectSourceInspection {
  rootPath: string;
  sourceId: string;
  kind: 'git' | 'folder';
  revision: string;
  fingerprint: string;
  dirty: boolean | null;
  truncated: boolean;
  files: string[];
}
export interface ProjectSourceContinuityInspection extends ProjectSourceInspection {
  scope: 'meaning-transition-continuity-v1';
  exclusions: { target: string | null; archivePrefix: string | null };
}

/** `vaultRoot` inside the source is left out of the probe, as the MCP probe does, so the vault's own writes never stale its receipt. */
export async function inspectTauriProjectSource(
  rootPath: string,
  vaultRoot?: string | null,
): Promise<ProjectSourceInspection | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<ProjectSourceInspection>('inspect_project_source', { rootPath, vaultRoot: vaultRoot ?? null });
}

/** Fixed V4 continuity probe; callers name a vault slug, never arbitrary exclusion paths. */
export async function inspectTauriProjectSourceContinuity(input: {
  sourceRoot: string;
  vaultRoot: string;
  targetSlug: string;
}): Promise<ProjectSourceContinuityInspection | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<ProjectSourceContinuityInspection>('inspect_project_source_continuity', input);
}

export async function pickTauriSourceDirectory(dialogTitle?:string):Promise<string|null> {
  const invoke=getTauriInvoke();
  return invoke?invoke<string|null>('pick_source_directory',dialogTitle?{dialogTitle}:undefined):null;
}
