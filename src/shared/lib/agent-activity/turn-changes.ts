import type { ActivityEntry } from '@/shared/contract/vault';
import { toSlugTarget } from './agent-activity-log';

const CHANGE_GROUP_ORDER = [
  'relationsRemoved', 'relationsReworded', 'relationsChanged', 'relationsAdded',
  'conceptsAdded', 'conceptsEdited', 'conceptsRenamed', 'conceptsRemoved',
] as const;

export type ChangeGroupKind = (typeof CHANGE_GROUP_ORDER)[number];

export interface ChangeLine {
  /** The concept the change stands on: a relation's own end, a renamed concept's old name. */
  slug: string;
  /** A relation's other end, or the name a renamed concept has now. */
  toSlug: string | null;
  why: string | null;
}

export interface ChangeGroup {
  kind: ChangeGroupKind;
  /** At least as many as `lines`: a batch counts its rows and names none. */
  count: number;
  lines: ChangeLine[];
}

const GROUP_BY_TOOL: Readonly<Record<string, ChangeGroupKind>> = {
  add_concept: 'conceptsAdded',
  add_concepts: 'conceptsAdded',
  absorb_document: 'conceptsAdded',
  add_relation: 'relationsAdded',
  add_relations: 'relationsAdded',
  patch_concept: 'conceptsEdited',
  reclassify_concept: 'conceptsEdited',
  rename_concept: 'conceptsRenamed',
  merge_concepts: 'conceptsRenamed',
  replace_relation: 'relationsChanged',
  delete_concept: 'conceptsRemoved',
  remove_relation: 'relationsRemoved',
};

/** Batch tools: one line stands for several rows, and the row count exists only in the summary text. */
const BATCH_TOOLS: ReadonlySet<string> = new Set(['add_concepts', 'add_relations']);

/**
 * Parses the MCP-owned summary text; if its wording changes the count falls back to 1, since an
 * undercount beats a turn that never appears.
 */
export function entryWeight(entry: ActivityEntry): number {
  if (!BATCH_TOOLS.has(entry.tool)) return 1;
  const matched = /(\d+) rows written/.exec(entry.summary);
  const rows = matched ? Number.parseInt(matched[1]!, 10) : 1;
  return rows > 0 ? rows : 1;
}

/** `a --type--> b`, with what stood there first when it was replaced: the summaries of the MCP server's relation tools. */
const RELATION = /^(?:remove |replace )?(\S+) --(\S+)--> (\S+)(?: with --(\S+)--> (\S+))?$/;
/** `rename a → b` and `merge a → b`. */
const MOVED = /^(?:rename|merge) (\S+) → (\S+)$/;

function readEntry(entry: ActivityEntry): { kind: ChangeGroupKind; line: ChangeLine | null } | null {
  const kind = GROUP_BY_TOOL[entry.tool];
  if (!kind) return null;
  const target = toSlugTarget(entry.target);
  const why = entry.why?.trim() || null;
  const named = target === null ? null : { slug: target, toSlug: null, why };
  if (kind === 'conceptsRenamed') {
    const moved = MOVED.exec(entry.summary);
    return { kind, line: moved ? { slug: moved[1]!, toSlug: moved[2]!, why } : named };
  }
  if (!kind.startsWith('relations')) return { kind, line: named };
  const relation = RELATION.exec(entry.summary);
  if (!relation) return { kind, line: named };
  const [, from, type, to, newType, newTo] = relation;
  const isSameRelation = newType === type && newTo === to;
  return {
    kind: kind === 'relationsChanged' && isSameRelation ? 'relationsReworded' : kind,
    line: { slug: from!, toSlug: newTo ?? to!, why },
  };
}

const lineKey = (line: ChangeLine): string => `${line.slug}\n${line.toSlug ?? ''}`;

/**
 * What the lines of one turn changed, by kind. Each change is told once: a concept edited twice is
 * one, and one the turn itself added is not also edited. O(entries).
 */
export function turnChangeGroups(entries: readonly ActivityEntry[]): ChangeGroup[] {
  const named = new Map<ChangeGroupKind, Map<string, ChangeLine>>();
  const unnamed = new Map<ChangeGroupKind, number>();
  for (const entry of entries) {
    const change = readEntry(entry);
    if (!change) continue;
    const { kind, line } = change;
    if (line === null || BATCH_TOOLS.has(entry.tool) && entryWeight(entry) > 1) {
      unnamed.set(kind, (unnamed.get(kind) ?? 0) + entryWeight(entry));
      continue;
    }
    const lines = named.get(kind) ?? new Map<string, ChangeLine>();
    const before = lines.get(lineKey(line));
    lines.set(lineKey(line), { ...line, why: line.why ?? before?.why ?? null });
    named.set(kind, lines);
  }
  const added = named.get('conceptsAdded');
  for (const key of added?.keys() ?? []) named.get('conceptsEdited')?.delete(key);
  return CHANGE_GROUP_ORDER.flatMap((kind) => {
    const lines = [...(named.get(kind)?.values() ?? [])];
    const count = lines.length + (unnamed.get(kind) ?? 0);
    return count > 0 ? [{ kind, count, lines }] : [];
  });
}

/** The concepts whose documents the changes stand on, the most changed first, then the one named last. O(lines). */
export function conceptsByTouches(groups: readonly ChangeGroup[]): { slug: string; count: number }[] {
  const touches = new Map<string, number>();
  for (const { kind, lines } of groups) {
    for (const line of lines) {
      const slug = kind === 'conceptsRenamed' ? (line.toSlug ?? line.slug) : line.slug;
      const count = (touches.get(slug) ?? 0) + 1;
      touches.delete(slug);
      touches.set(slug, count);
    }
  }
  return [...touches].map(([slug, count]) => ({ slug, count })).reverse().sort((a, b) => b.count - a.count);
}
