import { useCallback, useEffect, useMemo, useState } from 'react';

import { passageLabelFor, type PassageLabel } from '@/features/library';
import { closeSourceSearch, searchSourceUnits, type FoundSource } from '@/shared/lib/library/source-text-client';

import { sourceSearchPrefix } from './source-search-prefix';

/**
 * Says which files a search may read and how far it is; reading and matching are the app's
 * (`src-tauri/crates/vault-screens/src/source_search.rs`), which answers with each file's first passage and its count and
 * keeps the text. Files are read on the first keystroke, never on folder open, inside the granted
 * folder; nothing is kept on disk or sent. Caps: 200 files and 20 MB from listing sizes.
 */

/**
 * Markdown sources are searched by the vault index like every other `.md` file, so this reader never
 * opens one; it covers the formats the index does not read (PDF, CSV, DOCX and the rest). The match is
 * case-sensitive like the vault's own `.md` rule, so `README.MD` stays searchable here.
 */
export function isIndexedSource(path: string): boolean {
  return path.endsWith('.md');
}

/** Files one search may read, however small they are. */
const SOURCE_SEARCH_MAX_FILES = 200;
/** Bytes one search may read, however few files that is. */
const SOURCE_SEARCH_MAX_BYTES = 20 * 1024 * 1024;

/**
 * One file's first match. Not exported: it reaches callers as the value type of
 * `SourceSearchState.hits`, and a second name for it would be a second thing to keep
 * true.
 */
interface SourceSearchHit {
  path: string;
  /** The address of the first matching unit — what the caption's press opens. */
  anchor: string;
  /** The place that anchor names, in the extractor's own precision. */
  label: PassageLabel;
  /**
   * The unit's text, verbatim: whole, or of a long one the 2 KB around the match.
   *
   * A hard-wrapped line ends mid-sentence — line 11 of the fixture policy runs on into
   * "Bank transfers settle same day when" — and this is the file's own words, so it is
   * not trimmed to the matched phrase. The caption clips it visually; the string stays
   * true.
   */
  text: string;
  /** How many units in this file matched, for the passage count in the matches line. */
  matches: number;
}

export interface SourceSearchState {
  /**
   * `idle` — nothing typed, nothing read. `reading` — files are still arriving, so a
   * count is provisional. `ready` — every file within the cap has been read. `refused` —
   * the app did not finish reading, so a file outside `read` was never looked into.
   */
  phase: 'idle' | 'reading' | 'ready' | 'refused';
  /** The first matching unit per source path, for the rows that matched. */
  hits: ReadonlyMap<string, SourceSearchHit>;
  /** Units that matched, across every file — the passage half of the matches line. */
  passageCount: number;
  /** True when the file or byte cap kept files out of this search. */
  capped: boolean;
  /** Files whose text was not read, a PDF among them: a word in them was not looked for. */
  unreadCount: number;
  /** How many files this search is allowed to read at all. */
  plannedCount: number;
  /**
   * Which paths have been read, so a caller can tell an unread row from a row that held nothing;
   * filtering on `hits` alone would empty the list before reads land.
   */
  read: ReadonlySet<string>;
  /**
   * How many of those have been read so far — the numerator of the reading line.
   *
   * Distinct from `hits.size`, which counts only the files that *matched*: a folder
   * where nine of ten files hold nothing would otherwise report "1/10" forever and read
   * as stalled rather than finished.
   */
  readCount: number;
}

const EMPTY_HITS: ReadonlyMap<string, SourceSearchHit> = new Map();

const EMPTY_READ: ReadonlySet<string> = new Set();

const IDLE: SourceSearchState = {
  phase: 'idle',
  hits: EMPTY_HITS,
  passageCount: 0,
  capped: false,
  unreadCount: 0,
  plannedCount: 0,
  readCount: 0,
  read: EMPTY_READ,
};

/** One file this search may read, and the key of the version the listing saw. */
interface PlannedRead {
  path: string;
  stamp: string;
}

/** What the app said of one question, by file version. */
interface Answer {
  /** Tells the parts of one answer from those of the answer before it. */
  question: object;
  read: ReadonlySet<string>;
  hits: ReadonlyMap<string, SourceSearchHit>;
  unread: ReadonlySet<string>;
  capped: boolean;
  refused: boolean;
}

function hitFor(path: string, { matches, unit }: FoundSource): SourceSearchHit {
  return { path, anchor: unit.anchor, label: passageLabelFor(unit.anchor, [unit], path), text: unit.text, matches };
}

export function useSourceSearch({
  sources,
  rootPath,
  vaultScope,
  needle,
  enabled,
}: {
  /** The folder's source rows, with the size and mtime the listing already knows. */
  sources: readonly { path: string; bytes: number; mtime: number }[];
  /** The opened folder, which every source's path is inside. */
  rootPath: string | null;
  /** The folder session's identity, so another folder's units can never leak in. */
  vaultScope: string;
  /** The trimmed, lower-cased query. Empty means nothing has been typed. */
  needle: string;
  enabled: boolean;
}): SourceSearchState & { askAgain: () => void } {
  const active = enabled && needle.length > 0;

  /*
   * Which files a search may read, decided from the listing alone. Path order, so the
   * cap falls the same way twice on the same folder rather than on whatever the walk
   * happened to return first.
   */
  const { planned, capped } = useMemo(() => {
    const ordered = sourceSearchPrefix(
      sources.filter((source) => !isIndexedSource(source.path)),
      SOURCE_SEARCH_MAX_FILES + 1,
    );
    const planned: PlannedRead[] = [];
    let bytes = 0;
    let capped = false;
    for (const source of ordered) {
      if (planned.length >= SOURCE_SEARCH_MAX_FILES) {
        capped = true;
        break;
      }
      if (bytes + source.bytes > SOURCE_SEARCH_MAX_BYTES) {
        capped = true;
        break;
      }
      bytes += source.bytes;
      planned.push({ path: source.path, stamp: `${vaultScope}\u0000${source.path}@${source.mtime}` });
    }
    return { planned, capped };
  }, [sources, vaultScope]);

  const plannedKey = planned.map((file) => file.stamp).join('');

  /*
   * The newest answer, and what it answers. Until the next one lands it stays drawn, so a keystroke
   * does not blink the list; a file whose version left the plan leaves it at once.
   */
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const askAgain = useCallback(() => {
    setAnswer(null);
    setAttempt((previous) => previous + 1);
  }, []);
  if (!active && answer) setAnswer(null);

  useEffect(() => {
    if (!active || rootPath === null) return;
    // What it kept belongs to this search of this folder. Nothing waits on the close; a refused one
    // reaches the app log.
    return () => {
      void closeSourceSearch();
    };
  }, [active, rootPath, vaultScope]);

  useEffect(() => {
    if (!active || rootPath === null || planned.length === 0) return;
    let wanted = true;
    const question = {};
    const land = (read: readonly PlannedRead[], found: readonly FoundSource[], reply?: { capped: boolean; unread: readonly number[] }) => {
      if (!wanted) return;
      const landed = found.flatMap((hit) => {
        const file = planned[hit.file];
        return file ? [[file.stamp, hitFor(file.path, hit)] as const] : [];
      });
      setAnswer((current) => {
        const before = !reply && current?.question === question ? current : null;
        return {
          question,
          read: new Set([...(before?.read ?? []), ...read.map((file) => file.stamp)]),
          hits: new Map([...(before?.hits ?? []), ...landed]),
          unread: new Set(reply?.unread.flatMap((file) => planned[file]?.stamp ?? [])),
          capped: reply?.capped ?? before?.capped ?? false,
          refused: false,
        };
      });
    };
    searchSourceUnits({ rootPath, needle, paths: planned.map((file) => file.path) }, ({ read, hits }) =>
      land(read.flatMap((file) => planned[file] ?? []), hits),
    ).then(
      (reply) => land(planned, reply.hits, reply),
      () => {
        if (!wanted) return;
        setAnswer((current) =>
          current?.question === question ? { ...current, refused: true } : { question, read: new Set(), hits: new Map(), unread: new Set(), capped: false, refused: true },
        );
      },
    );
    return () => {
      wanted = false;
    };
    // `plannedKey` stands for `planned`: the same paths at the same mtimes are the same work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, needle, plannedKey, rootPath, attempt]);

  return useMemo(() => {
    if (!active) return { ...IDLE, askAgain };
    const hits = new Map<string, SourceSearchHit>();
    const read = new Set<string>();
    let passageCount = 0;
    let unreadCount = 0;
    for (const file of planned) {
      // Without an opened folder no file can be read.
      if (rootPath !== null && !answer?.read.has(file.stamp)) continue;
      read.add(file.path);
      if (answer?.unread.has(file.stamp)) unreadCount += 1;
      const hit = answer?.hits.get(file.stamp);
      if (!hit) continue;
      passageCount += hit.matches;
      hits.set(file.path, hit);
    }
    return {
      phase: answer?.refused ? 'refused' : read.size < planned.length ? 'reading' : 'ready',
      hits,
      passageCount,
      capped: capped || (answer?.capped ?? false),
      unreadCount,
      plannedCount: planned.length,
      readCount: read.size,
      read,
      askAgain,
    };
  }, [active, answer, askAgain, capped, planned, rootPath]);
}
