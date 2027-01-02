import type { VaultDoc } from '@/entities/docs-vault';
import type { MapPanelProps } from '@/shared/lib/features/map-seat';

import type { GrayAreaSelection } from './use-gray-area-check';

/** The chosen concepts a check can name, and the one project whose code it reads; null when there is no one project. */
export function checkedScope(documents: readonly string[], docs: readonly VaultDoc[]): { project: VaultDoc; concepts: VaultDoc[] } | null {
  const chosen = new Set(documents);
  const concepts = docs.filter((doc) => chosen.has(doc.slug) && typeof doc.frontmatter.uid === 'string');
  if (concepts.length === 0) return null;
  const projects = docs.filter((doc) => doc.frontmatter.kind === 'project');
  const domains = new Set(concepts.map((doc) => (doc.frontmatter.kind === 'domain' ? doc.slug : doc.frontmatter.domain)).filter((slug): slug is string => typeof slug === 'string'));
  const eligible = projects.filter((project) => concepts.some((doc) => doc.slug === project.slug)
    || (Array.isArray(project.frontmatter.domains) ? project.frontmatter.domains : []).some((slug) => domains.has(String(slug))));
  const project = eligible.length === 1 ? eligible[0] : projects.length === 1 ? projects[0] : undefined;
  return project ? { project, concepts } : null;
}

/** What keeps concepts of a map with projects from a check; `null` where there is none to check, or nothing is lacking. */
export function lackingForCheck(documents: readonly string[], docs: readonly VaultDoc[]): 'uid' | 'oneProject' | null {
  const chosen = new Set(documents);
  const concepts = docs.filter((doc) => chosen.has(doc.slug) && typeof doc.frontmatter.kind === 'string');
  if (concepts.length === 0 || !docs.some((doc) => doc.frontmatter.kind === 'project') || checkedScope(documents, docs) !== null) return null;
  return concepts.some((doc) => typeof doc.frontmatter.uid === 'string') ? 'oneProject' : 'uid';
}

export function selectionOf(
  { key, chosen, kept }: MapPanelProps['opening'],
  docs: readonly VaultDoc[],
  nameOf: (slug: string) => string,
): GrayAreaSelection | null {
  const scope = checkedScope(chosen.documents, docs);
  if (!scope) return null;
  const { project, concepts } = scope;
  const names = concepts.map((doc) => nameOf(doc.slug));
  return {
    key,
    agreed: kept,
    projectSlug: project.slug,
    projectUid: typeof project.frontmatter.uid === 'string' ? project.frontmatter.uid : undefined,
    projectName: nameOf(project.slug),
    uids: concepts.map((doc) => String(doc.frontmatter.uid)).sort(),
    names,
    label: chosen.setName ?? (names.length === 1 ? names[0]! : null),
  };
}
