/**
 * Agent settings from every scope: the bridge over `src-tauri/crates/agent-harness/src/harness_scopes/`. Rust opens a
 * constant list of files plus files the person picked, and returns only hook entries, two switches
 * and permission-rule counts; no `env` value, helper, `http` address or header, prompt or rule
 * text crosses this bridge. The same read carries one file from the repository's common Git folder,
 * `atlas-push-times.tsv`, as text: nothing else there is read. It also carries Guardrails' settings
 * that skip asking (`skipAsking`), which Rust reads and resolves; this side only draws them. A browser cannot read a home or dot
 * folder, so on the web both calls return `null` without invoking.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export type ScopeTool = 'claude-code' | 'codex';
export type ScopeName = 'user' | 'project' | 'local' | 'managed' | 'system';
export type ScopePlatform = 'macos' | 'linux' | 'windows';
export type ScopeFileStatus = 'read' | 'missing' | 'invalid' | 'unreadable';
export type ScopeOpenFailure =
  | 'link'
  | 'not-a-file'
  | 'not-a-folder'
  | 'permission-denied'
  | 'too-large'
  | 'io';
/** `other` covers a missing or unknown `type`. Only a `command` hook carries its command. */
export type ScopeHookKind = 'command' | 'http' | 'mcp_tool' | 'prompt' | 'agent' | 'other';

export interface ScopeHook {
  event: string;
  /** Position of the group in the event's array, then of the handler in the group's `hooks`. */
  group: number;
  handler: number;
  matcher: string | null;
  kind: ScopeHookKind;
  command: string | null;
  timeoutSeconds: number | null;
  async: boolean | null;
}

export interface ScopePermissionCounts {
  allow: number;
  deny: number;
  ask: number;
}

export interface ScopeFile {
  /**
   * `claude-user`, `codex-project`, …, `claude-home-<n>` for a Claude Code settings folder beside
   * `~/.claude` (the app's `CLAUDE_CONFIG_DIR`, a terminal profile), or `picked-<n>` for a file the
   * person picked.
   */
  id: string;
  tool: ScopeTool;
  scope: ScopeName;
  /**
   * Absolute path as shown on screen: a profile folder's name loses bidirectional and format
   * characters, so this can name a path that does not exist. Copy `realPath`.
   */
  path: string;
  /**
   * Absolute path on disk, for copying; it can hold bidirectional and format characters `path` leaves
   * out. `null` when it holds a control character, which a paste could run: nothing is offered to copy.
   */
  realPath: string | null;
  picked: boolean;
  status: ScopeFileStatus;
  /** Why an `unreadable` file could not be opened; `null` otherwise. */
  failure: ScopeOpenFailure | null;
  bytes: number | null;
  modifiedMs: number | null;
  /** At most 500 per file, in file order. */
  hooks: ScopeHook[];
  /** Handlers past that cap: counted, never returned. */
  hooksTruncated: number;
  /** Event keys the tool does not document: counted, their text never returned. */
  unknownEvents: number;
  disableAllHooks: boolean | null;
  allowManagedHooksOnly: boolean | null;
  permissionCounts: ScopePermissionCounts | null;
}

/** Codex hooks defined in a `config.toml`, named by event only. */
export interface ScopeInlineHooks {
  id: 'codex-project-config' | 'codex-user-config';
  tool: 'codex';
  scope: 'project' | 'user';
  path: string;
  status: ScopeFileStatus;
  failure: ScopeOpenFailure | null;
  /** Only names the Codex documentation lists. */
  events: string[];
  /** Other header names: counted, their text never returned. */
  unknownEvents: number;
}

/**
 * `atlas-push-times.tsv` in the repository's common Git folder. `no-git-folder`: the bound folder
 * has no `.git` of its own (a subfolder of a repository), so nothing was looked for. `missing` with
 * no path: its `.git` leads to no Git folder Atlas can use. `invalid`: not UTF-8. `text` holds
 * whole lines, at most the file's last 256 KiB.
 */
export interface ScopePushTimes {
  status: ScopeFileStatus | 'no-git-folder';
  path: string | null;
  failure: ScopeOpenFailure | null;
  text: string | null;
}

export type SkipRowKey = 'mode' | 'sandbox' | 'projectMcp' | 'inbound';
export type SkipIgnored = 'projectMode' | 'notStricter' | 'projectFile';
export type SkipUnknown = 'held' | 'refused' | 'other';
/** A JSON type, named when a setting holds a value of a type it does not take. */
export type SkipJsonType = 'string' | 'boolean' | 'number' | 'object' | 'array' | 'null';

export interface SkipSource {
  scope: ScopeName;
  fileId: string;
}

/** One row's answer for one settings folder, as Rust resolved it. */
export interface SkipFolderAnswer {
  /** The folder's User file id; `null` when no home folder is known. */
  folderId: string | null;
  /** The row's own value word (`auto`, `noEffect`, `hold`, …). */
  value: string;
  /** The built-in default decides it. */
  unset: boolean;
  /** At most 64 characters of an unknown value that decided it, controls removed. */
  unknown: string | null;
  /** The JSON type of a value of the wrong type that decided it; its content is never sent. */
  unknownType: SkipJsonType | null;
  source: SkipSource | null;
  skips: boolean;
  /** The mode row only: which file skips the bypass-permissions warning, if one does. */
  bypassWarning?: { skippedBy: SkipSource | null };
  /** The MCP row only: the untrusted folder's value, when it differs. */
  untrusted?: string;
}

export interface SkipFileLine {
  fileId: string;
  /**
   * Each key the row reads: the value as JSON spells it (`null` when not set or of another type),
   * the type of a wrong-typed value, and what the host does with a value it does not document.
   */
  values: { field: string; literal: string | null; wrongType: SkipJsonType | null; unknown: SkipUnknown | null }[];
  ignored: SkipIgnored[];
}

export interface SkipRow {
  key: SkipRowKey;
  fields: string[];
  /** The documentation page the rule was read from. */
  docs: string;
  /** The precedence the row names, highest first. */
  order: ScopeName[];
  /** Any folder lets a session skip asking by it. */
  skips: boolean;
  /** Every folder resolves to the same value from the same kind of source, with the same warning and untrusted reading. */
  agree: boolean;
  folders: SkipFolderAnswer[];
  files: SkipFileLine[];
  /** Ids of files the row needed that are invalid or unreadable. */
  leftOut: string[];
}

export interface SkipAsking {
  /** Every Claude Code settings folder read; `id` is its User file's id in `files`. */
  folders: { id: string; path: string }[];
  /**
   * The folders whose sessions start with every hook off, and the file whose `disableAllHooks`
   * decides it, in `folders` order. `folderId` is `null` when no home folder is known.
   */
  hooksOff: { folderId: string | null; fileId: string }[];
  /** Terminal-profile homes past the 16 Atlas reads. */
  homesNotRead: number;
  count: number;
  on: number;
  unresolved: number;
  /** The date the rules were read from the documentation, `YYYY-MM-DD`. */
  rulesReadOn: string;
  rows: SkipRow[];
}

export interface HarnessScopes {
  platform: ScopePlatform;
  /** The connected folder's absolute path. */
  repository: string;
  files: ScopeFile[];
  inlineHooks: ScopeInlineHooks[];
  worktree: {
    linked: boolean;
    /** The connected worktree's own Local file, when it exists and Claude Code reads another. */
    unusedLocalFile: string | null;
  };
  /** Git's view of the Local file Claude Code reads; `null` outside a work tree. */
  localFileGit: { tracked: boolean; ignored: boolean } | null;
  /** The record Checks › Push reads; a reply without it draws no Push times. */
  pushTimes?: ScopePushTimes;
  /** Guardrails' settings that skip asking; a reply without it draws no such group. */
  skipAsking?: SkipAsking;
}

export type PickRefusal = 'name' | 'link' | 'not-a-file' | 'in-repository' | 'too-many' | 'unreadable';

export type PickOutcome =
  | { outcome: 'held'; id: string; path: string }
  | { outcome: 'cancelled' }
  | { outcome: 'already-listed'; path: string }
  | { outcome: 'refused'; reason: PickRefusal; path: string; repository?: string };

function isHarnessScopesAvailable(): boolean {
  return typeof window !== 'undefined' && isTauri();
}

export async function readHarnessScopes(
  vaultPath: string,
  projectSlug: string,
): Promise<HarnessScopes | null> {
  if (!isHarnessScopesAvailable()) return null;
  return invoke<HarnessScopes>('read_harness_scopes', { vaultPath, projectSlug });
}

/** Opens the system file picker; Rust holds the chosen file until the app closes. */
export async function pickHarnessScopeFile(dialogTitle: string): Promise<PickOutcome | null> {
  if (!isHarnessScopesAvailable()) return null;
  return invoke<PickOutcome>('pick_harness_scope_file', { dialogTitle });
}
