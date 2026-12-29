import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ChevronDown, ChevronRight, FileText, Folder } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { VaultDoc, VaultTreeNode } from '@/entities/docs-vault';
import {
  OntologyMapKindGlyph,
  isOntologyMapRenderableKind,
} from '@/shared/ui/ontology-node/map-kind-glyph';
import {
  DEFAULT_DOCS_TREE_GROUP,
  DEFAULT_DOCS_TREE_SORT,
  useDocumentsOrder,
  type DocsTreeGroup,
  type DocsTreeSort,
  type OrderedDocuments,
} from '../model/use-documents-order';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { CONTAINMENT_LISTS } from '@/shared/lib/open-vault/validation-protocol';
import { cn } from '@/shared/lib/cn';
import { normalizeForMatch } from '@/shared/lib/search-match/normalize-for-match';
import { RowButton } from '@/shared/ui';
import { areaRowClass } from '@/shared/ui/surfaces/area';

const TREE_ROW_INSET_PX = 4;
const TREE_INDENT_PX = 12;
/** The press and hover a row that stays in its list answers with; the open one is part of its page. */
const ROW_LIFT = 'motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 motion-safe:active:scale-[0.99]';

/** An answered documents search: the query and the documents Rust matched by slug. */
export interface DocsTreeSearch {
  query: string;
  keptSlugs: ReadonlySet<string>;
}

interface Props {
  tree: VaultTreeNode;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
  /** The last answered search; absent, the tree is the list without one. */
  search?: DocsTreeSearch | null;
  /** A newer search is out: the rows drawn answer an older one. */
  searchBehind?: boolean;
  sort?: DocsTreeSort;
  group?: DocsTreeGroup;
  activeTag?: string | null;
  activeTagSlugs?: Set<string>;
  visibleDocSlugs?: Set<string>;
  docsBySlug?: Map<string, VaultDoc>;
}

function countDocs(node: VaultTreeNode, visibleDocSlugs?: Set<string>): number {
  if (node.type === 'doc') {
    if (!node.slug) return 0;
    return !visibleDocSlugs || visibleDocSlugs.has(node.slug) ? 1 : 0;
  }
  return (node.children ?? []).reduce(
    (sum, child) => sum + countDocs(child, visibleDocSlugs),
    0,
  );
}

function shownDocName(node: VaultTreeNode, docsBySlug: Map<string, VaultDoc> | undefined, locale: string): string {
  const frontmatter = node.slug ? docsBySlug?.get(node.slug)?.frontmatter : undefined;
  return resolveLocaleDisplayName(frontmatter, locale, node.title ?? node.name);
}

/** The kind a folder's name says (`capabilities`), or null for any other folder. */
function kindOfFolder(name: string): string | null {
  return CONTAINMENT_LISTS.find(({ list }) => list === name)?.kind ?? null;
}

/** A document's kind. Its folder says it for the rows inside, so only the open row and one that differs repeat it. */
function DocKindGlyph({
  slug,
  docsBySlug,
  saidByFolder,
}: {
  slug: string;
  docsBySlug?: Map<string, VaultDoc>;
  saidByFolder: string | null;
}) {
  const kind = docsBySlug?.get(slug)?.frontmatter?.kind;
  const kindText = typeof kind === 'string' ? kind : '';
  if (kindText && kindText === saidByFolder) return <span aria-hidden className="size-3 shrink-0" />;
  if (kindText && isOntologyMapRenderableKind(kindText)) {
    return <OntologyMapKindGlyph kind={kindText} size={12} className="shrink-0" />;
  }
  return (
    <FileText
      size={ICON_SIZE.sm}
      className="text-[color:var(--color-text-quaternary)]"
      aria-hidden
    />
  );
}

/**
 * A folder named for a kind (`capabilities`) reads as the kind the map shows, then the folder name in
 * code type, so the tree and the map use one word. Any other folder keeps its name.
 */
function FolderName({ name }: { name: string }) {
  const tFolder = useTranslations('docsVault.tree');
  const tKinds = useTranslations('kinds');
  const kind = CONTAINMENT_LISTS.find(({ list }) => list === name)?.kind;
  if (!kind) return <span className="min-w-0 flex-1 truncate">{name}</span>;
  const text = tFolder('kindFolder', { kind: tKinds(kind), folder: name });
  if (text === name) return <span className="min-w-0 flex-1 truncate" data-tree-kind-folder={kind}>{name}</span>;
  const at = text.lastIndexOf(name);
  return (
    <span className="min-w-0 flex-1 truncate" data-tree-kind-folder={kind}>
      {at < 0 ? text : (
        <>
          {text.slice(0, at)}
          <span className="font-mono text-label font-normal text-[color:var(--color-text-quaternary)]">{name}</span>
          {text.slice(at + name.length)}
        </>
      )}
    </span>
  );
}

function matchesVisibleDoc(node: VaultTreeNode, visibleDocSlugs?: Set<string>): boolean {
  if (!visibleDocSlugs) return true;
  if (node.type === 'doc') return Boolean(node.slug && visibleDocSlugs.has(node.slug));
  return node.children?.some((child) => matchesVisibleDoc(child, visibleDocSlugs)) ?? false;
}

function matchesTag(node: VaultTreeNode, activeTagSlugs?: Set<string>): boolean {
  if (!activeTagSlugs) return true;
  if (node.type === 'doc' && node.slug) return activeTagSlugs.has(node.slug);
  return node.children?.some((c) => matchesTag(c, activeTagSlugs)) ?? false;
}

/**
 * Rust answers for the manifest's documents; a tree row with no manifest document keeps its own
 * literal check of its name and path against the same answered query.
 */
function matchesSearch(
  node: VaultTreeNode,
  search: DocsTreeSearch | null,
  docsBySlug?: Map<string, VaultDoc>,
): boolean {
  if (!search) return true;
  if (node.slug && docsBySlug?.has(node.slug)) return search.keptSlugs.has(node.slug);
  return [node.title, node.name, node.slug, node.path]
    .filter((value): value is string => Boolean(value))
    .some((value) => normalizeForMatch(value).includes(search.query));
}

function containsSearchMatch(
  node: VaultTreeNode,
  search: DocsTreeSearch | null,
  visibleDocSlugs?: Set<string>,
  docsBySlug?: Map<string, VaultDoc>,
): boolean {
  if (!matchesVisibleDoc(node, visibleDocSlugs)) return false;
  if (!search) return true;
  if (node.type === 'doc') return matchesSearch(node, search, docsBySlug);
  return node.children?.some((child) =>
    containsSearchMatch(child, search, visibleDocSlugs, docsBySlug),
  ) ?? false;
}

function containsSelectedSlug(
  node: VaultTreeNode,
  selectedSlug: string | null,
  visibleDocSlugs?: Set<string>,
): boolean {
  if (!selectedSlug) return false;
  if (!matchesVisibleDoc(node, visibleDocSlugs)) return false;
  if (node.type === 'doc') return node.slug === selectedSlug;
  return node.children?.some((child) => containsSelectedSlug(child, selectedSlug, visibleDocSlugs)) ?? false;
}

function TreeNode({
  node,
  depth,
  selectedSlug,
  onSelect,
  search,
  activeTagSlugs,
  visibleDocSlugs,
  docsBySlug,
  ordered,
  folderKind,
}: {
  node: VaultTreeNode;
  depth: number;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
  search: DocsTreeSearch | null;
  activeTagSlugs?: Set<string>;
  visibleDocSlugs?: Set<string>;
  docsBySlug?: Map<string, VaultDoc>;
  ordered: OrderedDocuments;
  /** The kind the nearest folder named for one says. */
  folderKind: string | null;
}) {
  const locale = useLocale();
  // Filters auto-expand matching paths so a match is never hidden in a collapsed folder.
  const [open, setOpen] = useState(() =>
    containsSelectedSlug(node, selectedSlug, visibleDocSlugs),
  );
  // A document opened from elsewhere opens its folders; the person may then close them again.
  const [openedFor, setOpenedFor] = useState(selectedSlug);
  if (openedFor !== selectedSlug) {
    setOpenedFor(selectedSlug);
    if (containsSelectedSlug(node, selectedSlug, visibleDocSlugs)) setOpen(true);
  }
  if (!matchesVisibleDoc(node, visibleDocSlugs)) return null;
  if (!matchesTag(node, activeTagSlugs)) return null;
  if (!containsSearchMatch(node, search, visibleDocSlugs, docsBySlug)) return null;

  if (node.type === 'doc' && node.slug) {
    if (!matchesSearch(node, search, docsBySlug)) return null;
    const active = selectedSlug === node.slug;
    return (
      <RowButton
        active={active}
        onClick={() => onSelect(node.slug!)}
        aria-current={active ? 'page' : undefined}
        hoverSurface="lift"
        hoverInk="strong"
        className={cn(
          'group transition-[background-color,color,transform] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset',
          areaRowClass(active),
          !active && ROW_LIFT,
        )}
        style={{ paddingLeft: `${TREE_ROW_INSET_PX + depth * TREE_INDENT_PX}px` }}
      >
        <ChevronRight size={ICON_SIZE.sm} aria-hidden data-tree-slot="" className="invisible flex-none" />
        <DocKindGlyph slug={node.slug} docsBySlug={docsBySlug} saidByFolder={active ? null : folderKind} />
        <span className="min-w-0 flex-1 truncate">
          {shownDocName(node, docsBySlug, locale)}
        </span>
      </RowButton>
    );
  }

  const docCount = countDocs(node, visibleDocSlugs);
  const showsRows = open || Boolean(activeTagSlugs) || Boolean(search);
  // Closed over the open document, the folder stands in for its row.
  const holdsOpen = !showsRows && containsSelectedSlug(node, selectedSlug, visibleDocSlugs);
  const ownKind = kindOfFolder(node.name);
  return (
    <div>
      <RowButton
        tone="muted"
        active={holdsOpen}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-current={holdsOpen ? 'true' : undefined}
        className={cn(
          'font-[var(--font-weight-signature)] transition-[background-color,color,transform]',
          areaRowClass(holdsOpen),
          !holdsOpen && cn(ROW_LIFT, 'hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-secondary)]'),
        )}
        style={{ paddingLeft: `${TREE_ROW_INSET_PX + depth * TREE_INDENT_PX}px` }}
      >
        {open ? (
          <ChevronDown size={ICON_SIZE.sm} aria-hidden />
        ) : (
          <ChevronRight size={ICON_SIZE.sm} aria-hidden />
        )}
        {ownKind && isOntologyMapRenderableKind(ownKind) ? (
          // 15px in the 12px place of the other folders' mark, so the names keep one edge.
          <OntologyMapKindGlyph kind={ownKind} className="-mx-[1.5px] shrink-0" />
        ) : (
          <Folder size={ICON_SIZE.sm} aria-hidden />
        )}
        <FolderName name={node.name} />
        {docCount > 0 ? (
          <span
            data-token="engraved-numeral"
            className={cn('flex-none font-mono text-label tabular-nums [text-shadow:var(--engraved-numeral-text-shadow)]', holdsOpen ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--engraved-numeral-face)]')}
          >
            {docCount}
          </span>
        ) : null}
      </RowButton>
      {showsRows && node.children ? (
        <div>
          {ordered.childrenOf(node).map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedSlug={selectedSlug}
              onSelect={onSelect}
              search={search}
              activeTagSlugs={activeTagSlugs}
              visibleDocSlugs={visibleDocSlugs}
              docsBySlug={docsBySlug}
              ordered={ordered}
              folderKind={ownKind ?? folderKind}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Scrolls the list alone, to the open document's row: to the middle when none of it is in sight, and
 * only as far as it is cut when part of it is.
 */
function bringIntoView(list: HTMLElement | null): void {
  const row = list?.querySelector<HTMLElement>('[aria-current]');
  if (!list || !row) return;
  const seen = list.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  const isOutside = at.bottom <= seen.top || at.top >= seen.bottom;
  if (isOutside) list.scrollTop += (at.top + at.bottom - seen.top - seen.bottom) / 2;
  else if (at.bottom > seen.bottom) list.scrollTop += at.bottom - seen.bottom;
  else if (at.top < seen.top) list.scrollTop -= seen.top - at.top;
}

/** Another list opening under this one takes room from it; the open row, in sight before, stays in sight. */
function useOpenRowKeptInSight(list: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    let before = element.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const now = element.getBoundingClientRect();
      const row = element.querySelector<HTMLElement>('[aria-current]')?.getBoundingClientRect();
      if (row && now.height < before.height && row.top - now.top < before.height && row.bottom > now.top) bringIntoView(element);
      before = now;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [list]);
}

export function DocsVaultTree({
  tree,
  selectedSlug,
  onSelect,
  search = null,
  searchBehind = false,
  sort = DEFAULT_DOCS_TREE_SORT,
  group = DEFAULT_DOCS_TREE_GROUP,
  activeTag,
  activeTagSlugs,
  visibleDocSlugs,
  docsBySlug,
}: Props) {
  const t = useTranslations('vaultWidgets.tree');
  const tagSlugs = activeTag ? activeTagSlugs : undefined;
  const answeredQuery = search?.query;
  const keptSlugs = search?.keptSlugs;
  const treeSearch = useMemo<DocsTreeSearch | null>(
    () => (answeredQuery !== undefined && keptSlugs ? { query: normalizeForMatch(answeredQuery), keptSlugs } : null),
    [answeredQuery, keptSlugs],
  );
  const ordered = useDocumentsOrder(tree, sort, group);
  const list = useRef<HTMLElement>(null);
  const isListed = ordered !== null;
  useLayoutEffect(() => {
    if (isListed && selectedSlug) bringIntoView(list.current);
  }, [isListed, selectedSlug, sort, group]);
  useOpenRowKeptInSight(list);
  return (
    <nav
      ref={list}
      aria-label={t('navAria')}
      data-testid="docs-vault-tree"
      data-answered-query={search?.query}
      aria-busy={searchBehind || ordered === null}
      className="flex h-full flex-col gap-0.5 overflow-auto py-2 pl-2 [--map-node-hole-fill:var(--map-node-stroke-element)]"
    >
      {ordered?.childrenOf(ordered.tree).map((child) => (
        <TreeNode
          key={child.path}
          node={child}
          depth={0}
          selectedSlug={selectedSlug}
          onSelect={onSelect}
          search={treeSearch}
          activeTagSlugs={tagSlugs}
          visibleDocSlugs={visibleDocSlugs}
          docsBySlug={docsBySlug}
          ordered={ordered}
          folderKind={null}
        />
      ))}
    </nav>
  );
}
