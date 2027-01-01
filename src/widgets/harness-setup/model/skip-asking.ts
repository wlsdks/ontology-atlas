import type {
  HarnessScopes,
  ScopeFile,
  SkipAsking,
  SkipFolderAnswer,
  SkipRow,
} from '@/shared/lib/harness-scopes/tauri-harness-scopes';

/**
 * The words Guardrails › Settings that skip asking draws for what Rust resolved
 * (`src-tauri/crates/agent-harness/src/harness_scopes/skip_asking/`). Every rule, default and count is Rust's; this file
 * only picks a message for a value Rust named.
 */

/** A message in the `harnessSkipAsking` namespace, or `harness` when `harness` is set. */
export interface SkipMessage {
  key: string;
  values?: Record<string, string | number>;
  harness?: boolean;
}

const SKIP_KEY_PREFIX = 'skip:';

/** What skips asking first, each kind in the order the settings are named. */
export function skipRowsInOrder(group: SkipAsking): readonly SkipRow[] {
  return [...group.rows].sort((a, b) => Number(b.skips) - Number(a.skips));
}

export function skipOptionKey(row: Pick<SkipRow, 'key'>): string {
  return `${SKIP_KEY_PREFIX}${row.key}`;
}

export function skipRowOf(group: SkipAsking | null | undefined, key: string | null): SkipRow | null {
  if (!group || !key?.startsWith(SKIP_KEY_PREFIX)) return null;
  return group.rows.find((row) => skipOptionKey(row) === key) ?? null;
}

/** The text of an unknown value a file line shows: the JSON literal without its quotes. */
export function literalText(literal: string): string {
  try {
    const parsed: unknown = JSON.parse(literal);
    return typeof parsed === 'string' ? parsed : literal;
  } catch {
    return literal;
  }
}

export function valueMessage(row: SkipRow, answer: SkipFolderAnswer): SkipMessage {
  if (row.key === 'inbound' && answer.unknownType != null) {
    return {
      key: answer.value === 'refuse' ? 'wrongType.refused' : 'wrongType.held',
      values: { type: answer.unknownType },
    };
  }
  if (row.key === 'inbound' && answer.unknown !== null) {
    return {
      key: answer.value === 'refuse' ? 'unknownValue.refused' : 'unknownValue.held',
      values: { value: answer.unknown },
    };
  }
  if (answer.unset) return { key: `unset.${row.key}` };
  return { key: `value.${row.key}.${answer.value}` };
}

/** The value as a row in the list shows it: the built-in inbound default without its second half, which the inspector keeps. */
export function rowValueMessage(row: SkipRow, answer: SkipFolderAnswer): SkipMessage {
  if (row.key === 'inbound' && answer.unset) return { key: 'unsetRow.inbound' };
  return valueMessage(row, answer);
}

/** Every file some row needed and could not read, once, in the order the rows name them. */
export function leftOutIds(group: SkipAsking): string[] {
  return [...new Set(group.rows.flatMap((row) => row.leftOut))];
}

export function scopeName(scope: string): SkipMessage {
  return { key: `scopes.name.${scope}`, harness: true };
}

export function scopeWord(answer: SkipFolderAnswer): SkipMessage {
  return answer.source ? scopeName(answer.source.scope) : { key: 'builtIn' };
}

/** The row's source: a scope word or the built-in default, the folders' count, or that they differ. */
export function sourceMessage(row: SkipRow): { kind: 'one'; word: SkipMessage } | { kind: 'agree'; word: SkipMessage; count: number } | { kind: 'differ' } {
  const first = row.folders[0];
  if (!first) return { kind: 'one', word: { key: 'builtIn' } };
  if (!row.agree) return { kind: 'differ' };
  if (row.folders.length > 1) return { kind: 'agree', word: scopeWord(first), count: row.folders.length };
  return { kind: 'one', word: scopeWord(first) };
}

export function effectMessage(row: SkipRow, answer: SkipFolderAnswer): SkipMessage {
  switch (row.key) {
    case 'mode':
      return { key: `effect.mode.${answer.value}` };
    case 'sandbox':
      return { key: answer.value === 'on' ? 'effect.sandbox.on' : 'effect.sandbox.off' };
    case 'projectMcp':
      return { key: `effect.projectMcp.${answer.value}` };
    case 'inbound':
      return {
        key: answer.value === 'refuse' ? 'effect.inbound.refused' : answer.value === 'hold' ? 'effect.inbound.held' : 'effect.inbound.delivered',
      };
  }
}

/** Reason words come from the file's status and failure only, never from what the parser said. */
export function reasonMessage(file: ScopeFile): SkipMessage {
  if (file.status === 'invalid') return { key: 'scopes.reason.invalid', harness: true };
  const failure = file.failure ?? 'io';
  return { key: `scopes.reason.${failure.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`, harness: true };
}

export function fileById(scopes: HarnessScopes, id: string): ScopeFile | null {
  return scopes.files.find((file) => file.id === id) ?? null;
}

/** The file Copy path copies: the one that decides, else the first folder's User file. */
export function copyTargetOf(row: SkipRow, scopes: HarnessScopes): ScopeFile | null {
  const source = row.agree ? row.folders[0]?.source : null;
  const id = source?.fileId ?? row.folders[0]?.folderId ?? null;
  return id ? fileById(scopes, id) : null;
}
