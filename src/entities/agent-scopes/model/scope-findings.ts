import type {
  HarnessScopes,
  ScopeFile,
  ScopeHook,
  ScopeTool,
} from '@/shared/lib/harness-scopes/tauri-harness-scopes';

/**
 * The program Work status adds to an agent's hooks. It must match the helper's file name once
 * Work status ships it.
 */
export const WORK_STATUS_HELPER_NAME = 'ontology-atlas-agent-state';

/** Facts drawn as a line; each holds only when the files show it. */
export type ScopeFinding =
  | { kind: 'tool-gap'; blocking: ScopeTool; unblocked: ScopeTool }
  /** `folder`: the settings folder a User file turns hooks off for, when there is more than one. */
  | { kind: 'all-off'; fileId: string; path: string; folder: string | null }
  | { kind: 'managed-only'; skippedCount: number }
  | { kind: 'local-tracked'; path: string }
  | { kind: 'worktree-local'; folder: string; readFile: string; unusedFile: string }
  | { kind: 'codex-inline'; fileId: string; path: string; events: readonly string[] };

/** Facts drawn on one hook's row. */
export type ScopeHookTag =
  | { kind: 'two-files'; tool: ScopeTool; otherPaths: readonly string[] }
  | { kind: 'work-status' };

export interface ScopeFindings {
  lines: ScopeFinding[];
  /** Keyed by `scopeHookKey`. */
  tags: ReadonlyMap<string, readonly ScopeHookTag[]>;
}

export function scopeHookKey(fileId: string, hook: Pick<ScopeHook, 'event' | 'group' | 'handler'>): string {
  return `${fileId}:${hook.event}:${hook.group}:${hook.handler}`;
}

function programName(command: string): string {
  const trimmed = command.trim();
  const quote = trimmed[0] === '"' || trimmed[0] === "'" ? trimmed[0] : null;
  const program = quote
    ? trimmed.slice(1, trimmed.indexOf(quote, 1) < 0 ? undefined : trimmed.indexOf(quote, 1))
    : (trimmed.split(/\s+/)[0] ?? '');
  const name = program.split(/[\\/]/).pop() ?? '';
  return name.replace(/\.exe$/i, '');
}

export function isWorkStatusHook(hook: ScopeHook): boolean {
  return hook.kind === 'command' && hook.command !== null && programName(hook.command) === WORK_STATUS_HELPER_NAME;
}

function toolGapFinding(
  scopes: HarnessScopes,
  isGuardrailEvent: (event: string) => boolean,
): ScopeFinding | null {
  const readFiles = scopes.files.filter((file) => file.status === 'read');
  const blocks = (tool: ScopeTool) =>
    readFiles.some((file) => file.tool === tool && file.hooks.some((hook) => isGuardrailEvent(hook.event)));
  const present = (tool: ScopeTool) => readFiles.some((file) => file.tool === tool);
  if (!present('claude-code') || !present('codex')) return null;
  const [claude, codex] = [blocks('claude-code'), blocks('codex')];
  if (claude === codex) return null;
  return claude
    ? { kind: 'tool-gap', blocking: 'claude-code', unblocked: 'codex' }
    : { kind: 'tool-gap', blocking: 'codex', unblocked: 'claude-code' };
}

/**
 * One line per file whose `disableAllHooks` turns hooks off, as Rust resolves it per settings folder.
 * A managed, Local or Project file decides for every folder; a User file only for the sessions that
 * read it, so with more than one folder its line names that folder.
 */
function allOffFindings(scopes: HarnessScopes): ScopeFinding[] {
  const group = scopes.skipAsking;
  const out: ScopeFinding[] = [];
  for (const off of group?.hooksOff ?? []) {
    const file = scopes.files.find((candidate) => candidate.id === off.fileId);
    if (!file || out.some((finding) => finding.kind === 'all-off' && finding.fileId === file.id)) continue;
    const folder =
      file.scope === 'user' && (group?.folders.length ?? 0) > 1 ?
        (group?.folders.find((candidate) => candidate.id === off.folderId)?.path ?? null)
      : null;
    out.push({ kind: 'all-off', fileId: file.id, path: file.path, folder });
  }
  return out;
}

function managedOnlyFinding(files: readonly ScopeFile[]): ScopeFinding | null {
  const managed = files.find((file) => file.id === 'claude-managed');
  if (managed?.allowManagedHooksOnly !== true) return null;
  const skippedCount = files
    .filter((file) => file.tool === 'claude-code' && file.scope !== 'managed')
    .reduce((total, file) => total + file.hooks.length, 0);
  return { kind: 'managed-only', skippedCount };
}

function localFindings(scopes: HarnessScopes): ScopeFinding[] {
  const local = scopes.files.find((file) => file.id === 'claude-local');
  const out: ScopeFinding[] = [];
  const git = scopes.localFileGit;
  if (local && local.status !== 'missing' && git && (git.tracked || !git.ignored)) {
    out.push({ kind: 'local-tracked', path: local.path });
  }
  if (local && scopes.worktree.unusedLocalFile) {
    out.push({
      kind: 'worktree-local',
      folder: scopes.repository,
      readFile: local.path,
      unusedFile: scopes.worktree.unusedLocalFile,
    });
  }
  return out;
}

function hookTags(scopes: HarnessScopes): Map<string, ScopeHookTag[]> {
  const files = scopes.files;
  const tags = new Map<string, ScopeHookTag[]>();
  const add = (key: string, tag: ScopeHookTag) => tags.set(key, [...(tags.get(key) ?? []), tag]);
  const sameHook = new Map<string, { file: ScopeFile; hook: ScopeHook }[]>();
  for (const file of files) {
    for (const hook of file.hooks) {
      if (isWorkStatusHook(hook)) add(scopeHookKey(file.id, hook), { kind: 'work-status' });
      if (hook.kind !== 'command') continue;
      const identity = JSON.stringify([file.tool, hook.event, hook.matcher ?? '', hook.command]);
      sameHook.set(identity, [...(sameHook.get(identity) ?? []), { file, hook }]);
    }
  }
  // Two settings folders' User files (`~/.claude`, a profile home, a picked file outside any
  // repository): a session reads one of them, so the same hook in both is not in two files for any
  // session. A picked file inside another repository is that repository's Project file, not a folder.
  const folders = new Set(scopes.skipAsking?.folders.map((folder) => folder.id));
  const readTogether = (a: ScopeFile, b: ScopeFile) => !folders.has(a.id) || !folders.has(b.id);
  for (const entries of sameHook.values()) {
    for (const { file, hook } of entries) {
      const otherPaths = [
        ...new Set(
          entries
            .filter((other) => other.file.path !== file.path && readTogether(file, other.file))
            .map((other) => other.file.path),
        ),
      ];
      if (otherPaths.length === 0) continue;
      add(scopeHookKey(file.id, hook), { kind: 'two-files', tool: file.tool, otherPaths });
    }
  }
  return tags;
}

/** `isGuardrailEvent` names the events whose hooks can stop an action, as Setup's categories do. */
export function scopeFindings(
  scopes: HarnessScopes,
  isGuardrailEvent: (event: string) => boolean,
): ScopeFindings {
  const lines = [
    toolGapFinding(scopes, isGuardrailEvent),
    ...allOffFindings(scopes),
    managedOnlyFinding(scopes.files),
    ...localFindings(scopes),
    ...scopes.inlineHooks
      .filter((config) => config.events.length > 0)
      .map(
        (config): ScopeFinding => ({
          kind: 'codex-inline',
          fileId: config.id,
          path: config.path,
          events: config.events,
        }),
      ),
  ].filter((finding): finding is ScopeFinding => finding !== null);
  return { lines, tags: hookTags(scopes) };
}
