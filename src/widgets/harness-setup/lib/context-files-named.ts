import type { SetupArea } from '../ui/HarnessItemList';

export interface ContextFile {
  /** The row's key in Context, which selects it there. */
  key: string;
  path: string;
}

/** A file's names a record may test it by: its base name, without and with its extension, or a skill's folder. */
function namesOf(key: string, path: string): string[] {
  const lastPart = (text: string) => text.split('/').filter(Boolean).at(-1) ?? text;
  if (key.startsWith('skill:')) return [lastPart(key.slice('skill:'.length))];
  const base = lastPart(path);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? [base.slice(0, dot), base] : [base];
}

/**
 * The files Context lists whose name is exactly `name`, both sides in NFC, so a decomposed Hangul
 * name still finds its file. One entry per file, in Context's order, for Claude Code's and Codex's
 * agents alike. O(Context's rows).
 */
export function contextFilesNamed(context: SetupArea | undefined, name: string): ContextFile[] {
  if (!context) return [];
  const wanted = name.normalize('NFC');
  const found: ContextFile[] = [];
  const seen = new Set<string>();
  for (const category of [...context.categories, ...context.aside]) {
    for (const item of category.items) {
      if (seen.has(item.path)) continue;
      if (namesOf(item.key, item.path).some((candidate) => candidate.normalize('NFC') === wanted)) {
        seen.add(item.path);
        found.push({ key: item.key, path: item.path });
      }
    }
  }
  return found;
}

/** A name experiment records test a file by, and how many records name it. */
export interface TestedSubject {
  subject: string;
  count: number;
}

/**
 * The subjects of `records` that name `file`, the reverse of `contextFilesNamed` by the same names
 * and NFC, each with how many records list it: the most-named first, then by name. A subject keeps
 * the record's spelling, which Experiments' filter matches exactly. O(records · subjects).
 */
export function subjectsNamingFile(
  file: Pick<ContextFile, 'key' | 'path'>,
  records: readonly { subjects: readonly string[] }[],
): TestedSubject[] {
  const names = new Set(namesOf(file.key, file.path).map((name) => name.normalize('NFC')));
  const counts = new Map<string, number>();
  for (const record of records) {
    for (const subject of new Set(record.subjects)) {
      if (names.has(subject.normalize('NFC'))) counts.set(subject, (counts.get(subject) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([subject, count]) => ({ subject, count }))
    .sort((a, b) => b.count - a.count || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
}
