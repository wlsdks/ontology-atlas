import type {
  ConceptRow,
  DocumentRow,
  FolderCensus,
  FolderContents,
  FolderProjectRow,
  KeyedSplice,
  RelationRow,
  RowsPart,
  SourceFileRow,
  Splice,
  TreeRow,
  WalkNotice,
} from '@/shared/lib/open-vault/open-vault-protocol';

/**
 * The lists Rust sent for one open, as it sent them: nothing here orders, parses or derives a row.
 * A list no message touched keeps its array, and a row no message touched keeps its object, so a
 * screen that keys a memo by either recomputes only what changed.
 */
export interface HeldLists {
  documents: readonly DocumentRow[];
  concepts: readonly ConceptRow[];
  relations: readonly RelationRow[];
  projects: readonly FolderProjectRow[];
  sources: readonly SourceFileRow[];
  images: readonly string[];
  /** Per folder path of the documents tree (the root's is empty), its rows. */
  tree: ReadonlyMap<string, readonly TreeRow[]>;
  /**
   * Per key, its list, held as the record the manifest shows (`backlinkSources`, `tags`), so the
   * page keeps one copy of a list as long as the folder.
   */
  backlinks: KeyedLists;
  tags: KeyedLists;
  census: FolderCensus;
  /** What the folder holds, counted; `null` until Rust has said. */
  contents: FolderContents | null;
  walk: WalkNotice;
}

/** Lists by key, in the order Rust first sent each key. */
export type KeyedLists = Readonly<Record<string, readonly string[]>>;

const NO_ROWS: readonly never[] = [];
const NO_KEYS: ReadonlyMap<string, readonly never[]> = new Map();
const NO_LISTS: KeyedLists = {};

export const EMPTY_HELD_LISTS: HeldLists = {
  documents: NO_ROWS,
  concepts: NO_ROWS,
  relations: NO_ROWS,
  projects: NO_ROWS,
  sources: NO_ROWS,
  images: NO_ROWS,
  tree: NO_KEYS,
  backlinks: NO_LISTS,
  tags: NO_LISTS,
  census: { sourceConceptCount: 0, sourceKindCounts: {} },
  contents: null,
  walk: { walkTruncated: false, prunedDirs: [], skippedNoteDirs: [], unreadNotes: [] },
};

/** Why a message cannot be applied: the page missed one, so it asks Rust for the folder again. */
export class HeldListsGap extends Error {
  constructor(what: string) {
    super(`The folder's rows do not fit what this page holds: ${what}`);
    this.name = 'HeldListsGap';
  }
}

/**
 * `list` with `splices` applied. Each position is the list's own from before any of them; they come
 * in order and never overlap. O(list + rows).
 */
export function spliced<Row>(list: readonly Row[], splices: readonly Splice<Row>[] | undefined): readonly Row[] {
  if (!splices || splices.length === 0) return list;
  const next: Row[] = [];
  let from = 0;
  for (const { position, removed, rows } of splices) {
    if (position < from || position + removed > list.length) throw new HeldListsGap(`a splice at ${position}`);
    for (let at = from; at < position; at += 1) next.push(list[at]!);
    for (const row of rows) next.push(row);
    from = position + removed;
  }
  for (let at = from; at < list.length; at += 1) next.push(list[at]!);
  return next;
}

/** `lists` with `splices` applied per key; a list left empty leaves with its key. */
function keyedSpliced<Row>(
  lists: ReadonlyMap<string, readonly Row[]>,
  splices: readonly KeyedSplice<Row>[] | undefined,
): ReadonlyMap<string, readonly Row[]> {
  if (!splices || splices.length === 0) return lists;
  const byKey = new Map<string, Splice<Row>[]>();
  for (const { key, ...splice } of splices) {
    const held = byKey.get(key);
    if (held) held.push(splice);
    else byKey.set(key, [splice]);
  }
  const next = new Map(lists);
  for (const [key, keySplices] of byKey) {
    const list = spliced(lists.get(key) ?? NO_ROWS, keySplices);
    if (list.length === 0) next.delete(key);
    else next.set(key, list);
  }
  return next;
}

/** `lists` with `splices` applied per key, as a record; a list left empty leaves with its key. */
function keyedListsSpliced(lists: KeyedLists, splices: readonly KeyedSplice<string>[] | undefined): KeyedLists {
  if (!splices || splices.length === 0) return lists;
  const byKey = new Map<string, Splice<string>[]>();
  for (const { key, ...splice } of splices) {
    const held = byKey.get(key);
    if (held) held.push(splice);
    else byKey.set(key, [splice]);
  }
  const next: Record<string, readonly string[]> = { ...lists };
  for (const [key, keySplices] of byKey) {
    const list = spliced(Object.hasOwn(lists, key) ? lists[key]! : NO_ROWS, keySplices);
    if (list.length === 0) delete next[key];
    else next[key] = list;
  }
  return next;
}

/** The documents after `saved`: each named note keeps its row with the time it has now. */
function withSaved(documents: readonly DocumentRow[], saved: RowsPart['saved']): readonly DocumentRow[] {
  if (!saved || saved.length === 0) return documents;
  const next = documents.slice();
  for (const [position, mtime] of saved) {
    const row = next[position];
    if (!row) throw new HeldListsGap(`a save at ${position}`);
    // The mirror's date of the old time goes with it (`folder-mirror.ts`, `documentOf`).
    const { updatedAt: _stale, ...kept } = row as DocumentRow & { updatedAt?: string };
    next[position] = { ...kept, mtime };
  }
  return next;
}

/** `lists` after one message's rows. O(rows of the lists it touches). */
export function appliedPart(lists: HeldLists, part: RowsPart): HeldLists {
  return {
    documents: withSaved(spliced(lists.documents, part.documents), part.saved),
    concepts: spliced(lists.concepts, part.concepts),
    relations: spliced(lists.relations, part.relations),
    projects: spliced(lists.projects, part.projects),
    sources: spliced(lists.sources, part.sources),
    images: spliced(lists.images, part.images),
    tree: keyedSpliced(lists.tree, part.tree),
    backlinks: keyedListsSpliced(lists.backlinks, part.backlinks),
    tags: keyedListsSpliced(lists.tags, part.tags),
    census: part.census ?? lists.census,
    contents: part.contents ?? lists.contents,
    walk: part.walk ?? lists.walk,
  };
}

/**
 * `lists` after a set of parts, applied together once the last arrived. Every splice of every part
 * names positions of the lists before the set, so the parts' splices of one list are joined, in
 * order, and applied once.
 */
export function appliedParts(lists: HeldLists, parts: readonly RowsPart[]): HeldLists {
  if (parts.length === 1) return appliedPart(lists, parts[0]!);
  const joined: RowsPart = { part: 1, parts: 1 };
  const join = <Key extends keyof RowsPart>(key: Key) => {
    const all = parts.flatMap((part) => (part[key] as unknown[] | undefined) ?? []);
    if (all.length > 0) (joined as Record<string, unknown>)[key] = all;
  };
  for (const key of ['documents', 'saved', 'concepts', 'relations', 'projects', 'sources', 'images', 'tree', 'backlinks', 'tags'] as const) {
    join(key);
  }
  for (const part of parts) {
    if (part.census) joined.census = part.census;
    if (part.contents) joined.contents = part.contents;
    if (part.walk) joined.walk = part.walk;
  }
  return appliedPart(lists, joined);
}
