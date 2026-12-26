import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';

import { askedProjectSource } from '@/shared/lib/project-source/project-source-scope';

/**
 * The projects a code folder may belong to, out of `projectSlugs`: the one whose documents name
 * code, or all of them while several do or none does, and then only a person can say.
 * O(projects × (nodes + docs)).
 */
export function projectsOfCode(
  projectSlugs: readonly string[],
  nodes: readonly KnowledgeGraphNode[],
  docs: readonly VaultDoc[],
): readonly string[] {
  if (projectSlugs.length < 2) return projectSlugs;
  const namesCode = new Set(docs.flatMap((doc) => (typeof doc.frontmatter.path === 'string' && doc.frontmatter.path.trim() ? [doc.slug] : [])));
  const withCode = projectSlugs.filter((slug) => askedProjectSource(slug, nodes, docs).scope.documents.some((doc) => namesCode.has(doc.slug)));
  return withCode.length === 1 ? withCode : projectSlugs;
}
