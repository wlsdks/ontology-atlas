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
