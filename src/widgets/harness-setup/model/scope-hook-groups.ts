import { hookEventStep, type HookEventStep } from '@/entities/agent-files';
import { scopeHeadings, scopeHookKey, type ScopeHeading, type ScopeHookTag } from '@/entities/agent-scopes';
import type { HarnessScopes, ScopeFile, ScopeHook } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import type { SetupGroupId, SetupItem, ToolFilter } from './harness-setup';

/**
 * Setup's hook categories when the app has read every scope: each category lists the hooks of
 * every settings file under that file's heading, not only the repository's. Pure.
 */

export const SCOPE_HOOK_GROUPS: Readonly<Record<HookEventStep, SetupGroupId>> = Object.freeze({
  context: 'contextHooks',
  guardrails: 'blockingHooks',
  verification: 'hooks',
  other: 'otherHooks',
});

const HOOK_GROUP_IDS: ReadonlySet<SetupGroupId> = new Set(Object.values(SCOPE_HOOK_GROUPS));

export function isHookGroup(id: SetupGroupId): boolean {
  return HOOK_GROUP_IDS.has(id);
}

/** The selection key of one hook under its file, distinct from a report item's key. */
export function scopeOptionKey(file: ScopeFile, hook: ScopeHook): string {
  return `scope:${scopeHookKey(file.id, hook)}`;
}

/** One row of a file's hook list: the entries that run one script on one event, the first leading. */
export interface ScopeHookRow {
  hook: ScopeHook;
  entries: readonly ScopeHook[];
}

/** A file's heading whose `hooks` are its rows' first entries, so every count and selection follows the rows. */
export interface ScopeRowHeading extends ScopeHeading {
  rows: readonly ScopeHookRow[];
}

export interface ScopeHookGroup {
  headings: ScopeRowHeading[];
  /** Rows, not entries. */
  count: number;
}

/**
 * A file's hooks as rows: entries with the same command on the same event are one row, since they
 * run one script and differ only in the matcher (Codex lists a shell guard under `Bash`,
 * `exec_command` and `functions.exec_command`). A hook with no command stands alone. Keeps the
 * file's order. Pure, O(hooks).
 */
export function mergeHookRows(hooks: readonly ScopeHook[]): ScopeHookRow[] {
  const rows: { hook: ScopeHook; entries: ScopeHook[] }[] = [];
  const byScript = new Map<string, { hook: ScopeHook; entries: ScopeHook[] }>();
  for (const hook of hooks) {
    const identity = hook.kind === 'command' && hook.command !== null ? JSON.stringify([hook.event, hook.command, hook.async === true]) : null;
    const same = identity === null ? undefined : byScript.get(identity);
    if (same) {
      same.entries.push(hook);
      continue;
    }
    const row = { hook, entries: [hook] };
    rows.push(row);
    if (identity !== null) byScript.set(identity, row);
  }
  return rows;
}

/** O(files × hooks) per category. */
export function scopeHookGroups(scopes: HarnessScopes, filter: ToolFilter): Map<SetupGroupId, ScopeHookGroup> {
  const out = new Map<SetupGroupId, ScopeHookGroup>();
  for (const [step, id] of Object.entries(SCOPE_HOOK_GROUPS) as Array<[HookEventStep, SetupGroupId]>) {
    const headings = scopeHeadings(
      scopes,
      (hook, file) => (filter === null || file.tool === filter) && hookEventStep(hook.event) === step,
    )
      .filter(({ file }) => filter === null || file.tool === filter)
      .map(({ file, hooks }) => {
        const rows = mergeHookRows(hooks);
        return { file, rows, hooks: rows.map((row) => row.hook) };
      });
    const count = headings.reduce((sum, heading) => sum + heading.rows.length, 0);
    if (count > 0) out.set(id, { headings, count });
  }
  return out;
}

/** The script path a command names, or the whole command, for the detail's title. */
const SCRIPT_FILE = /\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb|ps1)$/i;
const INTERPRETERS = new Set(['bash', 'sh', 'zsh', 'node', 'python', 'python3', 'bun', 'deno', 'ruby', 'pwsh']);
const SHELL_SYNTAX = /[;|&<>`\n]|\$\(/;

/**
 * True when a hook's command does nothing but run one script file, alone or after an interpreter,
 * so its script name tells the whole story. Anything else (a pipe, a second command, redirection,
 * substitution, extra arguments) must be shown as written: the name alone could hide what runs.
 */
export function isPlainScriptCall(command: string): boolean {
  if (SHELL_SYNTAX.test(command)) return false;
  const tokens = command.trim().split(/\s+/).map((token) => token.replace(/["']/g, ''));
  const script = tokens.length === 2 && INTERPRETERS.has(tokens[0]!) ? tokens[1]! : tokens.length === 1 ? tokens[0]! : null;
  return script !== null && SCRIPT_FILE.test(script);
}

type TwoFilesTag = Extract<ScopeHookTag, { kind: 'two-files' }>;

/**
 * A merged row's tag. `part` names the tools of the entries in two files when the row's other
 * entries are in one; null when the whole row is, or a carrying entry matches every tool.
 */
export type ScopeRowTag = Exclude<ScopeHookTag, TwoFilesTag> | (TwoFilesTag & { part: readonly string[] | null });

/** A row's tags over every entry it stands for: one per kind, the files a hook is twice in joined. O(entries × tags). */
export function rowTags(entries: readonly ScopeHook[], tagsOf: (hook: ScopeHook) => readonly ScopeHookTag[]): ScopeRowTag[] {
  const out: ScopeRowTag[] = [];
  const carriers = new Map<string, ScopeHook[]>();
  for (const entry of entries) {
    for (const tag of tagsOf(entry)) {
      const same = out.findIndex((kept) => kept.kind === tag.kind && (tag.kind !== 'two-files' || (kept.kind === 'two-files' && kept.tool === tag.tool)));
      if (tag.kind === 'two-files') carriers.set(tag.tool, [...(carriers.get(tag.tool) ?? []), entry]);
      if (same === -1) out.push(tag.kind === 'two-files' ? { ...tag, part: null } : tag);
      else if (tag.kind === 'two-files') {
        const kept = out[same] as TwoFilesTag & { part: null };
        out[same] = { ...kept, otherPaths: [...new Set([...kept.otherPaths, ...tag.otherPaths])] };
      }
    }
  }
  return out.map((tag) => {
    if (tag.kind !== 'two-files') return tag;
    const carrying = new Set(carriers.get(tag.tool));
    const whole = carrying.size === entries.length || [...carrying].some((entry) => !entry.matcher);
    const part = [...new Set([...carrying].flatMap((entry) => (entry.matcher ?? '').split('|').map((tool) => tool.trim())))];
    return { ...tag, part: whole ? null : part };
  });
}

export function hookTitle(hook: ScopeHook): string {
  if (hook.kind !== 'command' || !hook.command) return hook.kind;
  const script = hook.command
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/["']/g, ''))
    .find((token) => SCRIPT_FILE.test(token));
  return script ?? hook.command;
}

/** A path as a person reads it: inside the repository relative to it, inside the home folder from `~`. */
export function displayPath(path: string, scopes: HarnessScopes): string {
  const repository = scopes.repository.replace(/[\\/]+$/, '');
  if (path.startsWith(`${repository}/`) || path.startsWith(`${repository}\\`)) return path.slice(repository.length + 1);
  const home = homeFolder(scopes);
  if (home && (path.startsWith(`${home}/`) || path.startsWith(`${home}\\`))) return `~${path.slice(home.length)}`;
  return path;
}

function homeFolder(scopes: HarnessScopes): string | null {
  for (const id of ['claude-user', 'codex-user']) {
    const file = scopes.files.find((entry) => entry.id === id);
    const match = file ? /^(.*?)[\\/]\.(?:claude|codex)[\\/][^\\/]+$/.exec(file.path) : null;
    if (match?.[1]) return match[1];
  }
  return null;
}

/**
 * The report's row for a hook in the repository's own file, so a missing script found by the scan
 * still marks the hook. Matched on the config path, the event and the script the command names.
 */
export function reportItemFor(
  file: ScopeFile,
  hook: ScopeHook,
  scopes: HarnessScopes,
  items: ReadonlyMap<string, SetupItem>,
): SetupItem | null {
  if (file.picked || (file.scope !== 'project' && file.scope !== 'local')) return null;
  const configPath = displayPath(file.path, scopes).replace(/\\/g, '/');
  for (const item of items.values()) {
    if (item.namedBy !== configPath || !item.events?.split(' · ').includes(hook.event)) continue;
    if (hook.command?.includes(item.label)) return item;
  }
  return null;
}
