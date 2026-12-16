import {
  frontmatterMargin,
  normalizeVaultSource,
  readFrontmatterEntry,
  readVaultSourceShape,
  restoreVaultSourceShape,
} from '@/shared/lib/vault-document/parse-frontmatter';

/** Patches frontmatter keys in place, keeping body, comments and key order; shared by local edits and agent proposals. */

export type FrontmatterUpdateValue =
  | string
  | number
  | boolean
  | string[]
  | Record<string, string | number | boolean>
  | null;

export function applyFrontmatterUpdates(
  source: string,
  updates: Record<string, FrontmatterUpdateValue>,
): string {
  // BOM and CRLF are normalized and restored, or a `\r` key would be appended as a duplicate.
  const shape = readVaultSourceShape(source);
  const raw = normalizeVaultSource(source);
  let fmLines: string[] = [];
  let body = raw;
  if (raw.startsWith('---')) {
    const end = raw.indexOf('\n---', 3);
    if (end !== -1) {
      fmLines = raw.slice(4, end).split('\n');
      // The serializer re-adds the separator, so leading newlines are stripped.
      body = raw.slice(end + 4).replace(/^(\r?\n)+/, '');
    }
  }
  const updatedKeys = new Set<string>();
  const nextLines: string[] = [];
  // Only a line at the frontmatter's margin is a key; the lines indented under a key are its
  // value, dropped with it when it is removed or replaced by a value of its own.
  const topLevel = frontmatterMargin();
  let swallowedIndent: string | null = null;
  // A key whose block is a list also owns the list items written at its own column.
  let swallowsItems = false;
  for (const [index, line] of fmLines.entries()) {
    const indent = /^\s*/.exec(line)?.[0] ?? '';
    const top = topLevel(line);
    const ownItem = swallowsItems && swallowedIndent === indent && top !== null && /^-(\s|$)/.test(top);
    if (top === null || ownItem) {
      const swallowed = swallowedIndent !== null
        && (line.trim() === '' || indent.length > swallowedIndent.length || ownItem);
      if (!swallowed) nextLines.push(line);
      continue;
    }
    swallowedIndent = null;
    swallowsItems = false;
    const entry = readFrontmatterEntry(top);
    if (!entry) {
      nextLines.push(line);
      continue;
    }
    const { key } = entry;
    if (!Object.hasOwn(updates, key)) {
      nextLines.push(line);
      continue;
    }
    updatedKeys.add(key);
    const value = updates[key];
    const opensBlock = entry.value === '' || /^[|>](?:[1-9][-+]?|[-+][1-9]?)?$/.test(entry.value);
    if (value === null || opensBlock) swallowedIndent = indent;
    swallowsItems = swallowedIndent !== null && entry.value === '' && opensList(fmLines, index + 1, indent.length);
    if (value === null) continue;
    nextLines.push(`${indent}${serializeKey(key)}: ${serializeFrontmatterValue(value)}`);
  }
  for (const [key, value] of Object.entries(updates)) {
    if (updatedKeys.has(key)) continue;
    if (value === null) continue;
    nextLines.push(`${serializeKey(key)}: ${serializeFrontmatterValue(value)}`);
  }
  // No keys left: omit the frontmatter block.
  if (nextLines.every((l) => l.trim() === '')) {
    return restoreVaultSourceShape(body, shape);
  }
  return restoreVaultSourceShape(
    `---\n${nextLines.join('\n')}\n---\n\n${body}`,
    shape,
  );
}

/** Whether the first line under a key indented `indent` deep, blank lines and comments aside, is a list item. */
function opensList(lines: string[], start: number, indent: number): boolean {
  const first = lines.slice(start).find((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  return first !== undefined && /^\s*-(\s|$)/.test(first) && first.length - first.trimStart().length >= indent;
}

function serializeKey(key: string): string {
  return /[:,#\[\]"'{}&|*!%@`\n\t]|^\s|\s$/.test(key) ? `"${escapeQuoted(key)}"` : key;
}

function serializeFrontmatterValue(
  v: Exclude<FrontmatterUpdateValue, null>,
): string {
  if (Array.isArray(v)) {
    return `[${v.map((s) => (needsQuote(s) ? `"${escapeQuoted(s)}"` : s)).join(', ')}]`;
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') {
    // Inline one-level object, the form `parseFrontmatter` round-trips.
    const entries = Object.entries(v).map(([k, value]) => {
      let serialized: string;
      if (typeof value === 'boolean') serialized = value ? 'true' : 'false';
      else if (typeof value === 'number') serialized = String(value);
      else serialized = needsQuote(value) ? `"${escapeQuoted(value)}"` : value;
      return `${serializeKey(k)}: ${serialized}`;
    });
    return `{ ${entries.join(', ')} }`;
  }
  return needsQuote(v) ? `"${escapeQuoted(v)}"` : v;
}

/*
 * Newline and quote characters force quoting, and newlines are escaped (`unquote` restores
 * them), or a value could inject keys. Four writers must agree on this rule.
 */
function needsQuote(s: string): boolean {
  if (/[:,#\[\]"'{}&|*!%@`\n\t]|^\s|\s$/.test(s)) return true;
  // Boolean- and number-shaped strings are quoted, or they read back retyped.
  return s === 'true' || s === 'false' || (s !== '' && !Number.isNaN(Number(s)));
}

function escapeQuoted(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

