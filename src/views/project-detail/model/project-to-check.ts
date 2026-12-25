import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { nameOrder } from "@/shared/lib/locale-text/text-order";

/** Rank order: a person's open decision first, then drift a person confirmed, then code drift, then gaps. */
export const TO_CHECK_REASONS = ["raised", "changed-since-review", "stale", "unverifiable", "definition-missing"] as const;
export type ToCheckReason = (typeof TO_CHECK_REASONS)[number];
/** What Review lists; a missing definition is a gap in the document, not a recheck. */
const REVIEW_REASONS: ReadonlySet<ToCheckReason> = new Set(["raised", "changed-since-review", "stale", "unverifiable"]);

export interface ToCheckRow {
  reason: ToCheckReason;
  nodeId: string;
  docSlug: string | null;
  name: string;
  kind: string;
  domainName: string | null;
  note?: string;
  reviewedBy?: string;
  path?: string;
  pathGone?: boolean;
  pathChangedAt?: string | null;
  documentChangedAt?: string | null;
}

export interface StaleEvidenceInput {
  path: string;
  gone: boolean;
  changedAt: string | null;
  /** The commit time of the concept's document, the one the walk compared the code change with. */
  documentChangedAt: string | null;
}

export interface ProjectToCheckInput {
  nodes: readonly KnowledgeGraphNode[];
  projectSlug: string;
  reviewRows: readonly ReviewQueueRow[];
  /** Only a measured walk passes stale paths; any other availability passes an empty map. */
  stalePaths: ReadonlyMap<string, StaleEvidenceInput>;
  /** Concepts whose cited code could not be compared. */
  untold: ReadonlyMap<string, unknown>;
  /** Slugs of the documents that do not say what their concept is. */
  undefinedSlugs: ReadonlySet<string>;
  domainNameById: ReadonlyMap<string, string>;
  locale: string;
}

export interface ProjectToCheck {
  /** Every row, grouped by reason in rank order; a concept appears once per reason it has. */
  rows: ToCheckRow[];
  conceptCount: number;
  /** One row per concept, under its highest-ranked reason, in `rows` order. */
  conceptRows: ToCheckRow[];
  /** The project's concepts Review lists, of every kind: the marks, the legend and the count read this one set. */
  reviewIds: ReadonlySet<string>;
  /** How many of the project's concepts could not be compared, so that `reviewIds` may be short of them. */
  untold: number;
  /** How many concepts Review lists in the whole folder, this project's among them. */
  folderReviewCount: number;
}

export function isProjectConcept(node: Pick<KnowledgeGraphNode, "id" | "projectIds">, projectSlug: string): boolean {
  return node.projectIds.includes(projectSlug) || node.id === `project:${projectSlug}`;
}

const nameOf = (node: KnowledgeGraphNode) => node.display ?? node.title;

/** Gone before moved, then the newest code change first. */
function byStaleUrgency(a: ToCheckRow, b: ToCheckRow): number {
  if (a.pathGone !== b.pathGone) return a.pathGone ? -1 : 1;
  const at = a.pathChangedAt ? Date.parse(a.pathChangedAt) : Number.NEGATIVE_INFINITY;
  const bt = b.pathChangedAt ? Date.parse(b.pathChangedAt) : Number.NEGATIVE_INFINITY;
  return at === bt ? 0 : bt - at;
}

/** The concepts of `nodes` Review lists. O(nodes + rows). */
function countToReview(nodes: readonly KnowledgeGraphNode[], reviewRows: readonly ReviewQueueRow[], stalePaths: ReadonlyMap<string, unknown>): number {
  const raised = new Set(reviewRows.filter((row) => REVIEW_REASONS.has(row.reason)).map((row) => row.slug));
  return nodes.filter((node) => stalePaths.has(node.id) || (node.hasOwnDocument !== false && raised.has(node.evidenceIds[0]))).length;
}

/** O(n) over the project's concepts plus a sort per reason. */
export function buildProjectToCheck(input: ProjectToCheckInput): ProjectToCheck {
  const concepts = input.nodes.filter((node) => isProjectConcept(node, input.projectSlug));
  const conceptBySlug = new Map<string, KnowledgeGraphNode>();
  for (const node of concepts) {
    const slug = node.evidenceIds[0];
    if (slug && node.hasOwnDocument !== false && !conceptBySlug.has(slug)) conceptBySlug.set(slug, node);
  }
  const rowFor = (node: KnowledgeGraphNode, reason: ToCheckReason): ToCheckRow => ({
    reason,
    nodeId: node.id,
    docSlug: node.evidenceIds[0] ?? null,
    name: nameOf(node),
    kind: node.kind,
    domainName: input.domainNameById.get(node.id) ?? null,
  });

  const groups = new Map<ToCheckReason, ToCheckRow[]>(TO_CHECK_REASONS.map((reason) => [reason, []]));
  for (const review of input.reviewRows) {
    const node = conceptBySlug.get(review.slug);
    if (!node) continue;
    groups.get(review.reason)!.push({
      ...rowFor(node, review.reason),
      ...(review.note ? { note: review.note } : {}),
      ...(review.reviewedBy ? { reviewedBy: review.reviewedBy } : {}),
    });
  }
  for (const node of concepts) {
    const stale = input.stalePaths.get(node.id);
    if (stale) {
      groups.get("stale")!.push({
        ...rowFor(node, "stale"),
        path: stale.path,
        pathGone: stale.gone,
        pathChangedAt: stale.changedAt,
        documentChangedAt: stale.documentChangedAt,
      });
    }
    // A concept without its own document borrows the slug of the document that named it.
    const slug = node.hasOwnDocument === false ? undefined : node.evidenceIds[0];
    if (slug && input.undefinedSlugs.has(slug)) {
      groups.get("definition-missing")!.push(rowFor(node, "definition-missing"));
    }
  }

  const byName = nameOrder(input.locale);
  const rows = TO_CHECK_REASONS.flatMap((reason) => groups.get(reason)!.sort((a, b) => (reason === "stale" ? byStaleUrgency(a, b) : 0) || byName(a.name, b.name)));
  const firstRowPerConcept = new Map<string, ToCheckRow>();
  for (const row of rows) if (!firstRowPerConcept.has(row.nodeId)) firstRowPerConcept.set(row.nodeId, row);
  const conceptRows = [...firstRowPerConcept.values()];
  return {
    rows,
    conceptCount: conceptRows.length,
    conceptRows,
    reviewIds: new Set(rows.filter((row) => REVIEW_REASONS.has(row.reason)).map((row) => row.nodeId)),
    untold: concepts.filter((node) => input.untold.has(node.id)).length,
    folderReviewCount: countToReview(input.nodes, input.reviewRows, input.stalePaths),
  };
}
