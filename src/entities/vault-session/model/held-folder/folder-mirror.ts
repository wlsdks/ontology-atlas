import {
  projectOfRow,
  type FolderProject as Project,
  type VaultDoc,
  type VaultManifest,
  type VaultOntologyDerivation,
  type VaultTreeNode,
} from '@/entities/docs-vault';
import type {
  ConceptRow,
  DocumentRow,
  FolderProjectRow,
  RelationRow,
  TreeRow,
} from '@/shared/lib/open-vault/open-vault-protocol';
import type { HeldLists } from './held-lists';

/**
 * What screens read of an open folder, in today's shapes, made from the rows Rust sent: each row
 * becomes one object, kept while its row is the same object, and nothing is parsed, derived or
 * sorted here. Every list keeps Rust's order, which its searches answer in by position. Where a
 * shape is its row and one field more (a document, a note of the tree), the row is the shape, so
 * the page holds each once.
 */
export interface FolderMirror {
  lists: HeldLists;
  manifest: VaultManifest;
  ontology: VaultOntologyDerivation;
  projects: readonly Project[];
}

type OntologyNode = VaultOntologyDerivation['nodes'][number];
type OntologyEdge = VaultOntologyDerivation['edges'][number];

const nodeByRow = new WeakMap<ConceptRow, OntologyNode>();
const edgeByRow = new WeakMap<RelationRow, OntologyEdge>();
const projectByRow = new WeakMap<FolderProjectRow, Project>();

function made<Row extends object, Shape>(cache: WeakMap<Row, Shape>, row: Row, make: (row: Row) => Shape): Shape {
  let shape = cache.get(row);
  if (!shape) cache.set(row, (shape = make(row)));
  return shape;
}

/**
 * Today's documents: each row, with its time also written as ISO on it once. A row whose time
 * changes is a new row (`held-lists.ts`, `withSaved`), so a date written stays true. O(rows).
 */
function documentsOf(rows: readonly DocumentRow[]): VaultDoc[] {
  for (const row of rows as Array<DocumentRow & { updatedAt?: string }>) {
    if (row.updatedAt === undefined) row.updatedAt = new Date(row.mtime).toISOString();
  }
  return rows as unknown as VaultDoc[];
}

function nodeOf(row: ConceptRow): OntologyNode {
  return {
    id: row.id,
    title: row.title,
    display: row.display ?? row.title,
    ...(row.displayLocales ? { displayLocales: row.displayLocales } : {}),
    kind: row.kind,
    sourceSlug: row.source,
    hasOwnDocument: row.hasOwnDocument,
    ...(row.createdBy !== undefined ? { createdBy: row.createdBy } : {}),
    ...(row.ref !== undefined ? { ref: row.ref } : {}),
    source: 'frontmatter',
    ...(row.summary !== undefined ? { summary: row.summary } : {}),
    ...(row.summaryUnread ? { summaryUnread: true } : {}),
    projectIds: row.projectIds,
  };
}

function edgeOf(row: RelationRow): OntologyEdge {
  return {
    id: `${row.from}--${row.type}-->${row.to}`,
    from: row.from,
    to: row.to,
    type: row.type,
    source: 'frontmatter',
    sourceSlug: row.source,
    ...(row.label !== undefined ? { label: row.label } : {}),
    ...(row.listedOnly ? { listedOnly: true } : {}),
  };
}

/** Kept per list: the list a shape list was made from, and that shape list. */
interface MadeList<Row, Shape> {
  rows: readonly Row[];
  shapes: readonly Shape[];
}

function madeList<Row extends object, Shape>(
  previous: MadeList<Row, Shape> | undefined,
  rows: readonly Row[],
  cache: WeakMap<Row, Shape>,
  make: (row: Row) => Shape,
): MadeList<Row, Shape> {
  if (previous?.rows === rows) return previous;
  return { rows, shapes: rows.map((row) => made(cache, row, make)) };
}

const NODE_KIND_MISSING_WARNING =
  'vault 의 .md 어디에도 frontmatter `kind:` 가 없어 ontology 후보가 비어있습니다. 문서 상단 `---` 블록에 `kind: project` (또는 domain / capability / element / document) 추가 시 즉시 노드로 자랍니다.';

/**
 * One folder's tree, each folder's node kept while its rows and every node below it are the same.
 * A note's node is its row. O(tree rows); `next` holds the folders only.
 */
function treeOf(
  rootName: string,
  lists: ReadonlyMap<string, readonly TreeRow[]>,
  previous: Map<string, { rows: readonly TreeRow[] | undefined; row: TreeRow | null; node: VaultTreeNode }>,
  next: Map<string, { rows: readonly TreeRow[] | undefined; row: TreeRow | null; node: VaultTreeNode }>,
): VaultTreeNode {
  const nodeAt = (path: string, row: TreeRow | null): VaultTreeNode => {
    const rows = lists.get(path);
    // A note, or a folder with nothing below it, is its row: no memory to keep for it.
    if (rows === undefined && row !== null) return row;
    const children = rows?.map((child) => nodeAt(child.path, child));
    const held = previous.get(path);
    const isSame =
      held !== undefined &&
      held.row === row &&
      held.rows === rows &&
      (children === undefined || children.every((child, at) => held.node.children?.[at] === child)) &&
      (row !== null || held.node.name === rootName);
    const node: VaultTreeNode = isSame
      ? held.node
      : {
          ...(row ? { name: row.name, path: row.path, type: row.type } : { name: rootName, path: '', type: 'dir' as const }),
          ...(row?.slug !== undefined ? { slug: row.slug } : {}),
          ...(row?.title !== undefined ? { title: row.title } : {}),
          ...(children ? { children } : {}),
        };
    next.set(path, { rows, row, node });
    return node;
  };
  return nodeAt('', null);
}

/** What one mirror keeps to make the next from: every shape list and the tree's nodes. */
export interface MirrorMemory {
  nodes?: MadeList<ConceptRow, OntologyNode>;
  edges?: MadeList<RelationRow, OntologyEdge>;
  projects?: MadeList<FolderProjectRow, Project>;
  tree: Map<string, { rows: readonly TreeRow[] | undefined; row: TreeRow | null; node: VaultTreeNode }>;
  previous: FolderMirror | null;
}

export function createMirrorMemory(): MirrorMemory {
  return { tree: new Map(), previous: null };
}

/**
 * The mirror of `lists` for a folder named `rootName`. Lists that did not change since `memory`'s
 * last mirror keep their arrays and their objects. O(rows of the lists that changed + tree rows).
 */
export function mirrorOf(lists: HeldLists, rootName: string, memory: MirrorMemory): FolderMirror {
  const before = memory.previous;
  memory.nodes = madeList(memory.nodes, lists.concepts, nodeByRow, nodeOf);
  memory.edges = madeList(memory.edges, lists.relations, edgeByRow, edgeOf);
  memory.projects = madeList(memory.projects, lists.projects, projectByRow, projectOfRow);

  const treeChanged = !before || before.lists.tree !== lists.tree || before.manifest.tree.name !== rootName;
  let tree: VaultTreeNode;
  if (treeChanged) {
    const next = new Map<string, MirrorMemory['tree'] extends Map<string, infer V> ? V : never>();
    tree = treeOf(rootName, lists.tree, memory.tree, next);
    memory.tree = next;
  } else {
    tree = before.manifest.tree;
  }

  const sameManifest =
    before &&
    before.lists.documents === lists.documents &&
    before.lists.sources === lists.sources &&
    before.lists.backlinks === lists.backlinks &&
    before.lists.tags === lists.tags &&
    before.lists.walk === lists.walk &&
    before.lists.contents === lists.contents &&
    before.manifest.tree === tree;
  const { walk } = lists;
  const manifest: VaultManifest = sameManifest
    ? before.manifest
    : {
        version: '2026-04-23',
        generatedAt: new Date().toISOString(),
        ...(walk.walkTruncated ? { walkTruncated: true } : {}),
        ...(walk.prunedDirs.length ? { prunedDirs: walk.prunedDirs } : {}),
        ...(walk.skippedNoteDirs.length ? { skippedNoteDirs: walk.skippedNoteDirs } : {}),
        ...(lists.contents ? { contents: lists.contents } : {}),
        docs: documentsOf(lists.documents),
        ...(lists.sources.length ? { sources: lists.sources as VaultManifest['sources'] } : {}),
        backlinkSources: lists.backlinks as Record<string, string[]>,
        tags: lists.tags as Record<string, string[]>,
        tree,
      };

  const sameOntology =
    before &&
    before.lists.concepts === lists.concepts &&
    before.lists.relations === lists.relations &&
    before.lists.census === lists.census;
  const ontology: VaultOntologyDerivation = sameOntology
    ? before.ontology
    : {
        nodes: memory.nodes.shapes as OntologyNode[],
        edges: memory.edges.shapes as OntologyEdge[],
        sourceConceptCount: lists.census.sourceConceptCount,
        sourceKindCounts: lists.census.sourceKindCounts,
        warnings: lists.concepts.length === 0 ? [NODE_KIND_MISSING_WARNING] : [],
      };

  const mirror: FolderMirror = {
    lists,
    manifest,
    ontology,
    projects: memory.projects.shapes,
  };
  memory.previous = mirror;
  return mirror;
}
