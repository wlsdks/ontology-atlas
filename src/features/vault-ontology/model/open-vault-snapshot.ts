import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { Project } from '@/entities/project';
import { sameRecord } from '@/shared/lib/identity/keep-if-equal';
import { readDisplayLocales } from '@/shared/lib/locale-text/locale-display-name';
import type { ConceptRow, GraphSnapshotChange } from '@/shared/lib/open-vault/encode-snapshot-change';
import { splicesBetween, type Splice } from '@/shared/lib/open-vault/list-splices';
import { NODE_KINDS, type GraphSnapshot, type NodeKind } from '@/shared/lib/open-vault/open-vault-protocol';
import { projectCardOf } from '@/shared/lib/search-match/project-card';

const KNOWN_NODE_KINDS: ReadonlySet<string> = new Set(NODE_KINDS);

/** Every name search matches, the title first, then the display name and each locale's name. */
function namesOf(node: KnowledgeGraphNode): string[] {
  const names = [node.title];
  if (node.display !== undefined) names.push(node.display);
  for (const name of Object.values(node.displayLocales ?? {})) names.push(name);
  return names;
}

/** What the documents tree matches by name: the title, then every `display_<locale>`. */
function documentNamesOf(doc: VaultDoc): string[] {
  return [doc.title, ...Object.values(readDisplayLocales(doc.frontmatter) ?? {})];
}

/** What the documents palette ranks as a document's summary. */
function documentSummaryOf(doc: VaultDoc): string {
  return doc.description || doc.definitionPreview || '';
}

function nodeKindOf(kind: unknown): NodeKind {
  return typeof kind === 'string' && KNOWN_NODE_KINDS.has(kind) ? (kind as NodeKind) : 'other';
}

/** What one revision is made of; Rust's replies index these lists by position. */
export interface SnapshotLists {
  nodes: readonly KnowledgeGraphNode[];
  documents: readonly VaultDoc[];
  projects: readonly Project[];
}

/** The concepts, the documents and the projects as one whole snapshot, O(nodes + documents + projects). */
export function graphSnapshotOf({ nodes, documents, projects }: SnapshotLists): GraphSnapshot {
  const projectIds: string[] = [];
  const projectPosition = new Map<string, number>();
  const positionOfProject = (id: string) => {
    let position = projectPosition.get(id);
    if (position === undefined) {
      position = projectIds.length;
      projectIds.push(id);
      projectPosition.set(id, position);
    }
    return position;
  };
  return {
    nodeIds: nodes.map((node) => node.id),
    nodeKinds: nodes.map((node) => nodeKindOf(node.kind)),
    nodeNames: nodes.map(namesOf),
    nodeSummaries: nodes.map((node) => node.summary ?? ''),
    nodeProjects: nodes.map((node) => node.projectIds.map(positionOfProject)),
    projectIds,
    documentKinds: documents.map((doc) => nodeKindOf(doc.frontmatter?.kind)),
    documentSlugs: documents.map((doc) => doc.slug),
    documentPaths: documents.map((doc) => doc.path),
    documentNames: documents.map(documentNamesOf),
    documentSummaries: documents.map(documentSummaryOf),
    documentTags: documents.map((doc) => doc.tags),
    projects: projects.map(projectCardOf),
  };
}

/** Whether both concepts make the same row: an object the graph made again is compared by what Rust reads. */
function sameConcept(held: KnowledgeGraphNode, next: KnowledgeGraphNode): boolean {
  return (
    held === next ||
    (held.id === next.id &&
      nodeKindOf(held.kind) === nodeKindOf(next.kind) &&
      (held.summary ?? '') === (next.summary ?? '') &&
      sameRecord(held.projectIds, next.projectIds) &&
      sameRecord(namesOf(held), namesOf(next)))
  );
}

function sameDocument(held: VaultDoc, next: VaultDoc): boolean {
  return (
    held === next ||
    (held.slug === next.slug &&
      held.path === next.path &&
      nodeKindOf(held.frontmatter?.kind) === nodeKindOf(next.frontmatter?.kind) &&
      documentSummaryOf(held) === documentSummaryOf(next) &&
      sameRecord(held.tags, next.tags) &&
      sameRecord(documentNamesOf(held), documentNamesOf(next)))
  );
}

function sameProject(held: Project, next: Project): boolean {
  return held === next || sameRecord(projectCardOf(held), projectCardOf(next));
}

const withRows = <Item, Row>(splices: readonly Splice<Item>[], rowOf: (item: Item) => Row): Splice<Row>[] =>
  splices.map(({ position, removed, rows }) => ({ position, removed, rows: rows.map(rowOf) }));

/** Past this share of the rows, the whole folder costs less than the splices. */
const CHANGED_SHARE_MAX = 1 / 8;

/**
 * What turns `held.lists`, whose project ids Rust holds at `held.projectIds`, into `next`, with the
 * ids known after it: `same` when no row differs, `whole` when too many do. O(rows) comparisons,
 * most of them of one pointer.
 */
export function changeBetween(
  held: { lists: SnapshotLists; projectIds: ReadonlyMap<string, number> },
  next: SnapshotLists,
): { change: GraphSnapshotChange; projectIds: ReadonlyMap<string, number> } | 'same' | 'whole' {
  const nodes = splicesBetween(held.lists.nodes, next.nodes, (node) => node.id, sameConcept);
  const documents = splicesBetween(held.lists.documents, next.documents, (doc) => doc.slug, sameDocument);
  const projects = splicesBetween(held.lists.projects, next.projects, (project) => project.slug, sameProject);
  const rowsChanged = [...nodes, ...documents, ...projects].reduce((sum, { removed, rows }) => sum + Math.max(removed, rows.length), 0);
  if (rowsChanged === 0) return 'same';
  if (rowsChanged > CHANGED_SHARE_MAX * (next.nodes.length + next.documents.length + next.projects.length)) return 'whole';

  const projectIds = new Map(held.projectIds);
  const positionOf = (id: string) => {
    const position = projectIds.get(id) ?? projectIds.size;
    projectIds.set(id, position);
    return position;
  };
  const concepts = withRows(
    nodes,
    (node): ConceptRow => ({
      kind: nodeKindOf(node.kind),
      id: node.id,
      names: namesOf(node),
      summary: node.summary ?? '',
      projects: node.projectIds.map(positionOf),
    }),
  );
  return {
    change: {
      projectIds: [...projectIds.keys()].slice(held.projectIds.size),
      concepts,
      documents: withRows(documents, (doc) => ({
        kind: nodeKindOf(doc.frontmatter?.kind),
        slug: doc.slug,
        path: doc.path,
        names: documentNamesOf(doc),
        summary: documentSummaryOf(doc),
        tags: doc.tags,
      })),
      projects: withRows(projects, projectCardOf),
    },
    projectIds,
  };
}
