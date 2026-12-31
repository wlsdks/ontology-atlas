import type { RecheckConcept } from '@/entities/library-round';
import type { ChangeSince } from '@/shared/lib/git/tauri-recheck';
import type { StaleNote } from '@/shared/lib/open-vault/evidence-protocol';
import type { RecheckRow } from './recheck';

/** A cited file that changed since its concept was last checked. */
export interface ChangedFile {
  path: string;
  /** The names it had before, the one the document cites it by first. */
  earlierNames: readonly string[];
}

/** What changed behind one listed concept since a person last checked it. */
export interface RowChanges {
  /** Newest first; `null` when Git could not say. */
  commits: readonly ChangeSince[] | null;
  areCommitsRead: boolean;
  /** The file the row is told by first. */
  files: readonly ChangedFile[];
  areFilesRead: boolean;
  /** The commit the files are compared from; `null` when there is none, so no line can be shown. */
  comparedFrom: string | null;
  source: string | null;
  /** Names the lines: they stay the same until one of the files changes again. */
  key: string;
}

/** The part of `row` whose code moved, or `null` for a question, a missing file or a document that alone changed. */
export function movedPartOf(row: RecheckRow): RecheckRow | null {
  const part = row.reason === 'stale' ? row : row.alsoMoved;
  return part && !part.pathGone && part.path !== undefined ? part : null;
}

/** Joins what Git told of the commits and of the files behind `part`. O(files). */
export function rowChanges(
  part: RecheckRow,
  commits: { read: boolean; list: readonly ChangeSince[] | null },
  note: { read: boolean; found: StaleNote | undefined },
): RowChanges {
  const told = (part.behind ?? part).path!;
  const moved = note.found?.moved ?? [];
  const files = moved.length === 0 ? [{ path: told, earlierNames: [] }] : [...moved.filter((file) => file.path === told), ...moved.filter((file) => file.path !== told)];
  const comparedFrom = note.found?.comparedFrom ?? null;
  const source = note.found?.source ?? part.source ?? null;
  return {
    commits: commits.list,
    areCommitsRead: commits.read,
    files,
    areFilesRead: note.read,
    comparedFrom,
    source,
    key: [source ?? '', comparedFrom ?? '', ...moved.map((file) => `${file.path}@${file.commit}`)].join('\0'),
  };
}

/** What a recheck run read of `concept`'s code, as its record tells it. */
export function recordedChanges({ files, basis, source, comparedFrom }: RecheckConcept): RowChanges {
  return {
    commits: null,
    areCommitsRead: true,
    files: files.map((path) => ({ path, earlierNames: [] })),
    areFilesRead: true,
    comparedFrom: comparedFrom ?? null,
    source: source ?? null,
    key: [source ?? '', comparedFrom ?? '', basis ?? ''].join('\0'),
  };
}
