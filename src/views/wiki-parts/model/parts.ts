import type { VaultDoc } from '@/entities/docs-vault';
import type { RecentChange, WikiPlace } from '@/shared/contract/wiki';
import { groupedBy } from '@/shared/lib/grouped-by';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { normalizeForMatch } from '@/shared/lib/search-match/normalize-for-match';

/** A part of the code that has a page: a capability of the map, or a folder where the map has none. */
export interface WikiPart {
  /** What the address names it by: the concept's slug, or the folder's path. */
  key: string;
  place: WikiPlace;
  name: string;
  /** The domain it belongs to, or the first folders of its path. */
  group: string;
  groupName: string;
  definition: string | null;
}

export const keyOfPlace = (place: WikiPlace) => (place.kind === 'concept' ? place.slug : place.path);

const kindOf = ({ frontmatter }: VaultDoc) => (typeof frontmatter.kind === 'string' ? frontmatter.kind.trim() : '');

const byName = (locale: string) => {
  const { compare } = new Intl.Collator(locale, { numeric: true });
  return (one: WikiPart, other: WikiPart) =>
    Number(one.group === '') - Number(other.group === '') || compare(one.groupName, other.groupName) || compare(one.group, other.group) || compare(one.name, other.name);
};

/** The capabilities of the map, by name inside their domains. */
export function conceptParts(docs: readonly VaultDoc[], locale: string, noGroup: string): WikiPart[] {
  const nameOf = (doc: VaultDoc) => resolveLocaleDisplayName(doc.frontmatter, locale, doc.title);
  const domains = new Map(docs.filter((doc) => kindOf(doc) === 'domain').map((doc) => [doc.slug, nameOf(doc)]));
  const parts = docs.filter((doc) => kindOf(doc) === 'capability').map((doc): WikiPart => {
    const domain = typeof doc.frontmatter.domain === 'string' ? doc.frontmatter.domain : '';
    const group = domains.has(domain) ? domain : '';
    return {
      key: doc.slug,
      place: { kind: 'concept', slug: doc.slug },
      name: nameOf(doc),
      group,
      groupName: domains.get(group) ?? noGroup,
      definition: doc.definitionPreview ?? null,
    };
  });
  return parts.sort(byName(locale));
}

const headOf = (path: string, names: number) => path.split('/').slice(0, names).join('/');

/** Folders that hold code, by path: those that share their first two names are a group, or else their first; one alone stands with the others. */
export function folderParts(folders: readonly string[], locale: string, words: { topFolder: string; otherFolders: string }): WikiPart[] {
  const byTwo = groupedBy(folders, (path) => headOf(path, 2));
  const lone = folders.filter((path) => byTwo.get(headOf(path, 2))!.length === 1);
  const byOne = groupedBy(lone, (path) => headOf(path, 1));
  const groupOf = (path: string) => {
    if (byTwo.get(headOf(path, 2))!.length > 1) return headOf(path, 2);
    return byOne.get(headOf(path, 1))!.length > 1 ? headOf(path, 1) : '';
  };
  const parts = folders.map((path): WikiPart => {
    const group = groupOf(path);
    const name = path === '.' ? words.topFolder : group === '' || path === group ? path : path.slice(group.length + 1);
    return { key: path, place: { kind: 'folder', path }, name, group, groupName: group || words.otherFolders, definition: null };
  });
  return parts.sort(byName(locale));
}

export type ListItem =
  | { kind: 'group'; key: string; name: string; count: number }
  /** `isAfterDays`: the first without a day below those that have one. */
  | { kind: 'part'; key: string; part: WikiPart; isAfterDays: boolean }
  /** `next`: the part that the press shows first. */
  | { kind: 'all'; key: string; group: string; count: number; next: string };

/** How many parts of a group stand before its rest is asked for, and up to how many it is always whole. */
const FEW = 3;
const MOST_WHOLE = 6;

/** Where each part stands among those that changed, the newest first. */
export const newestFirst = (recent: readonly RecentChange[]): ReadonlyMap<string, number> =>
  new Map(recent.flatMap(({ part, change }, at) => (change.committedAt === null ? [] : [[keyOfPlace(part), at] as const])));

/** The rows of the list: in each group the parts that changed last, then the others by name. A large group shows a few until its rest is asked for. */
export function listItems(parts: readonly WikiPart[], newness: ReadonlyMap<string, number>, unfolded: ReadonlySet<string>, opened: string | null): ListItem[] {
  const at = ({ key }: WikiPart) => newness.get(key) ?? Number.MAX_SAFE_INTEGER;
  return [...groupedBy(parts, ({ group }) => group)].flatMap(([group, its]): ListItem[] => {
    const ordered = [...its].sort((one, other) => at(one) - at(other));
    const isWhole = its.length <= MOST_WHOLE || unfolded.has(group);
    const shown = isWhole ? ordered : ordered.filter(({ key }, place) => place < FEW || key === opened);
    const undated = isWhole ? ordered.findIndex(({ key }) => !newness.has(key)) : -1;
    const next = ordered.find((part) => !shown.includes(part));
    return [
      { kind: 'group', key: `group ${group}`, name: its[0]!.groupName, count: its.length },
      ...shown.map((part, place): ListItem => ({ kind: 'part', key: part.key, part, isAfterDays: place > 0 && place === undated })),
      ...(next ? [{ kind: 'all', key: `all ${group}`, group, count: its.length, next: next.key } satisfies ListItem] : []),
    ];
  });
}

export interface Found {
  parts: WikiPart[];
  pages: { slug: string; title: string }[];
  sources: { path: string; name: string }[];
}

const MOST_FOUND = 40;

/** What of the Wiki has `query` in its name. */
export function findInWiki(query: string, all: Found): Found | null {
  const wanted = normalizeForMatch(query);
  if (wanted === '') return null;
  const has = (...texts: readonly string[]) => texts.some((text) => normalizeForMatch(text).includes(wanted));
  return {
    parts: all.parts.filter(({ name, key }) => has(name, key)).slice(0, MOST_FOUND),
    pages: all.pages.filter(({ title, slug }) => has(title, slug)).slice(0, MOST_FOUND),
    sources: all.sources.filter(({ name }) => has(name)).slice(0, MOST_FOUND),
  };
}
