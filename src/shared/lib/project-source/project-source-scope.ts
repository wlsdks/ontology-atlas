import type { VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ProjectSourceScope } from "@/shared/lib/project-source/project-source-protocol";

type ScopeNode = Pick<KnowledgeGraphNode, "id" | "kind" | "title" | "projectIds" | "agentSlug">;
type ScopeDoc = Pick<VaultDoc, "slug" | "frontmatter" | "meaningEvidencePaths">;

export interface AskedProjectSource {
  scope: ProjectSourceScope;
  /** Changes when an answer can change: with the documents drawn, their fields or their evidence. */
  key: string;
}

/** A document's fields as text, kept while the document object is: a save replaces one object. */
const fieldTexts = new WeakMap<object, string>();

function fieldText(doc: ScopeDoc): string {
  let text = fieldTexts.get(doc);
  if (text === undefined) {
    text = JSON.stringify([doc.frontmatter, doc.meaningEvidencePaths ?? []]);
    fieldTexts.set(doc, text);
  }
  return text;
}

/** Some callers name a project by its file name, which is the end of its node's id. */
const isInProject = (node: ScopeNode, projectSlug: string) =>
  node.projectIds.includes(projectSlug)
  || (node.kind === "project"
    && (node.agentSlug === projectSlug || node.id === projectSlug || node.id.endsWith(`:${projectSlug}`)));

/**
 * Names the documents and loose elements the map draws inside `projectSlug`, for Rust to read them
 * from disk. A project written by hand may be undrawn, so its document also counts by its slug.
 * O(nodes + docs), and the fields of the project's own documents once each.
 */
export function askedProjectSource(
  projectSlug: string,
  nodes: readonly ScopeNode[],
  docs: readonly ScopeDoc[],
): AskedProjectSource {
  const drawn = new Map<string, number>();
  const loose: ProjectSourceScope["loose"] = [];
  for (const node of nodes) {
    if (!isInProject(node, projectSlug)) continue;
    if (node.agentSlug) drawn.set(node.agentSlug, (drawn.get(node.agentSlug) ?? 0) + 1);
    else if (node.kind === "element") loose.push({ id: node.id, title: node.title });
  }
  const documents: ProjectSourceScope["documents"] = [];
  const fields: string[] = [];
  for (const doc of docs) {
    const isProject = doc.frontmatter.kind === "project"
      && (doc.slug === projectSlug || doc.frontmatter.slug === projectSlug);
    const count = drawn.get(doc.slug);
    if (count === undefined && !isProject) continue;
    documents.push({ slug: doc.slug, nodes: count ?? 0 });
    fields.push(fieldText(doc));
  }
  const scope = { documents, loose };
  return { scope, key: [projectSlug, JSON.stringify(scope), ...fields].join("\n") };
}
