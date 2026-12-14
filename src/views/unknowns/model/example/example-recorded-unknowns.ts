import type { RecordedUnknown, RecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** The headings the native reader (`vault-document`'s `uncertainty_items`) reads a concept's unknowns under. */
const UNCERTAINTY_HEADINGS = new Set(['uncertainty', 'open questions', 'unknowns', 'not checked', 'confidence']);
const HUMAN_DECIDES = 'human_decides';
const FRONTMATTER = /^---\n([\s\S]*?)\n---(?:\n|$)/;

/** `key: value` of a frontmatter line, unquoted; `null` when the line is absent. */
function frontmatterText(frontmatter: string, key: string): string | null {
  const match = frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*)$`, 'm'));
  if (!match) return null;
  const value = match[1]!.trim();
  return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}

/** Backticked tokens that read as repository paths: relative, with a `/`, a folder or a named file. */
function pathsNamed(statement: string): string[] {
  const tokens = statement.split('`').filter((_, index) => index % 2 === 1);
  const paths = tokens
    .map((token) => token.replace(/[:#]L\d+(?:-L\d+)?$/, ''))
    .filter((token) => !/^[/.]|\s|:\/\//.test(token) && token.includes('/') && (token.endsWith('/') || /\.[a-z][a-z0-9]*$/i.test(token)));
  return [...new Set(paths)];
}

/** The open items of the first uncertainty section of `lines`, each with its 1-based file line. */
function uncertaintyItems(slug: string, lines: readonly string[], firstLine: number): RecordedUnknown[] {
  const start = lines.findIndex((line) => {
    const heading = line.match(/^##\s+(.+?)\s*#*\s*$/);
    return heading !== null && UNCERTAINTY_HEADINGS.has(heading[1]!.toLowerCase());
  });
  if (start === -1) return [];
  const items: RecordedUnknown[] = [];
  for (let index = start + 1; index < lines.length && !/^#{1,2}\s/.test(lines[index]!); index += 1) {
    const item = lines[index]!.match(/^(?:[-*+]|\d{1,9}[.)])\s+(.*)$/);
    if (!item) continue;
    const task = item[1]!.match(/^\[([ xX])\]\s+(.*)$/);
    if (task && task[1] !== ' ') continue;
    const statement = (task ? task[2]! : item[1]!).trim();
    if (!statement || /^not mapped yet:/i.test(statement)) continue;
    const state = task ? 'needsRun' : /[?？]$/.test(statement) ? 'question' : 'unread';
    items.push({ slug, line: firstLine + index, statement, state, paths: pathsNamed(statement) });
  }
  return items;
}

/**
 * What the bundled example's documents record as unknown, in the native reader's answer shape: per
 * document by slug, a reserved document's row first, then its section's open items. A plain reading
 * of the same rules, enough for the sample's one-line items; a folder's answer is always the native
 * one. O(total lines).
 */
export function exampleRecordedUnknowns(texts: ReadonlyMap<string, string>): RecordedUnknowns {
  const rows: RecordedUnknown[] = [];
  let documentsRead = 0;
  for (const slug of [...texts.keys()].sort()) {
    const text = texts.get(slug)!.replace(/\r\n?/g, '\n');
    const head = text.match(FRONTMATTER);
    if (!head || !frontmatterText(head[1]!, 'kind')) continue;
    documentsRead += 1;
    if (frontmatterText(head[1]!, 'review_state') === HUMAN_DECIDES) {
      rows.push({ slug, line: null, statement: frontmatterText(head[1]!, 'review_note') ?? '', state: 'raised', paths: [] });
    }
    const linesBeforeBody = head[0].split('\n').length - (head[0].endsWith('\n') ? 1 : 0);
    rows.push(...uncertaintyItems(slug, text.slice(head[0].length).split('\n'), linesBeforeBody + 1));
  }
  return { rows, documentsRead, documentsUnreadable: 0 };
}
