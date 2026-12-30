import type { VaultDoc } from '@/entities/docs-vault';
import type { WikiPlace } from '@/shared/contract/wiki';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { normalizeForMatch } from '@/shared/lib/search-match/normalize-for-match';

/** A part of the code that has a page: a capability of the map, or a folder where the map has none. */
export interface WikiPart {
  /** What the address names it by: the concept's slug, or the folder's path. */
  key: string;
  place: WikiPlace;
  /** What it is called in full: a folder by its whole path. */
  name: string;
  /** The domain it belongs to; empty without one, and for a folder. */
  group: string;
  /** What holds it: the domain, or the folder above. */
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

/** The folders that hold code, by path. */
export function folderParts(folders: readonly string[], locale: string, topFolder: string): WikiPart[] {
  const { compare } = new Intl.Collator(locale, { numeric: true });
  return folders
    .map((path): WikiPart => ({
      key: path,
      place: { kind: 'folder', path },
      name: path === '.' ? topFolder : path,
      group: '',
      groupName: path.slice(0, Math.max(0, path.lastIndexOf('/'))),
      definition: null,
    }))
    .sort((one, other) => Number(one.key === '.') - Number(other.key === '.') || compare(one.key, other.key));
}

/** A row of the tree: a part, what holds parts, or a folder that is both. */
export interface WikiNode {
  key: string;
  name: string;
  mark: 'domain' | 'part' | 'folder';
  part: WikiPart | null;
  children: WikiNode[];
  /** The parts below it. */
  count: number;
}

/** The parts under their domains, those without one last; folders under the folders above them. */
export function treeOf(parts: readonly WikiPart[]): WikiNode[] {
  return parts.some(({ place }) => place.kind === 'folder') ? folderTree(parts) : domainTree(parts);
}

function domainTree(parts: readonly WikiPart[]): WikiNode[] {
  const roots: WikiNode[] = [];
  const domains = new Map<string, WikiNode>();
  for (const part of parts) {
    const row: WikiNode = { key: part.key, name: part.name, mark: 'part', part, children: [], count: 0 };
    if (part.group === '') {
      roots.push(row);
      continue;
    }
    let domain = domains.get(part.group);
    if (!domain) {
      domain = { key: part.group, name: part.groupName, mark: 'domain', part: null, children: [], count: 0 };
      domains.set(part.group, domain);
      roots.push(domain);
    }
    domain.children.push(row);
    domain.count += 1;
  }
  return roots;
}

function folderTree(parts: readonly WikiPart[]): WikiNode[] {
  const top: WikiNode = { key: '', name: '', mark: 'folder', part: null, children: [], count: 0 };
  const byPath = new Map([['', top]]);
  const at = (path: string): WikiNode => {
    const known = byPath.get(path);
    if (known) return known;
    const cut = path.lastIndexOf('/');
    const node: WikiNode = { key: path, name: path.slice(cut + 1), mark: 'folder', part: null, children: [], count: 0 };
    byPath.set(path, node);
    at(path.slice(0, Math.max(0, cut))).children.push(node);
    return node;
  };
  for (const part of parts) {
    const node = at(part.key);
    node.part = part;
    if (part.key === '.') node.name = part.name;
  }
  return top.children.map(settled);
}

/** Joins a folder that holds one folder and no code to that folder, and counts what is below. */
function settled(node: WikiNode): WikiNode {
  const children = node.children.map(settled);
  const [only] = children;
  if (node.part === null && children.length === 1 && only) return { ...only, name: `${node.name}/${only.name}` };
  return { ...node, children, count: children.reduce((sum, child) => sum + child.count + Number(child.part !== null), 0) };
}

/** Up to how many parts the list stands unfolded whole. */
const MOST_WHOLE = 12;

/** The rows that hold `key`, from the outermost in. */
export function holdersOf(tree: readonly WikiNode[], key: string | null): string[] {
  if (key === null) return [];
  for (const node of tree) {
    if (node.key === key) return [];
    if (node.children.some((child) => child.key === key)) return [node.key];
    const inner = holdersOf(node.children, key);
    if (inner.length > 0) return [node.key, ...inner];
  }
  return [];
}

export interface TreeRow {
  node: WikiNode;
  depth: number;
  isUnfolded: boolean;
}

/** The rows that are seen. `turned` holds what the person, or an opened part, folded or unfolded. */
export function rowsOf(tree: readonly WikiNode[], turned: ReadonlyMap<string, boolean>, partCount: number, depth = 0): TreeRow[] {
  return tree.flatMap((node) => {
    const isUnfolded = node.children.length > 0 && (turned.get(node.key) ?? partCount <= MOST_WHOLE);
    return [{ node, depth, isUnfolded }, ...(isUnfolded ? rowsOf(node.children, turned, partCount, depth + 1) : [])];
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
