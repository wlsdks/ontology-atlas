import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { rankProjectMatches, type Project } from "@/entities/project";
import {
  findNameMatch,
  idSearchText,
  NAME_TIER_SCORE,
  normalizeForMatch,
  summaryIncludes,
} from "@/shared/lib/search-match/node-name-match";

/**
 * Detects file-path-shaped element titles (a slash segment ending in a short code extension) to
 * demote the row's weight; the path is never hidden because it is the only label.
 */
export function isPathLikeTitle(title: string): boolean {
  return /\/.*\.[a-z0-9]{1,5}$/i.test(title.trim());
}

/**
 * What carried the match, so a row can say why it is listed; one shape for concepts and
 * projects. `name` is a specific name (often not the drawn one), `summary` the descriptive prose, `id` the
 * identifier.
 */
export interface SearchMatchEvidence {
  field: "name" | "summary" | "id";
  text: string;
}

export interface OntologySearchPage {
  results: OntologySearchResult[];
  total: number;
  /** `total` split by node kind, so a caller can subtract an overlap without matching again. */
  totalByKind: Readonly<Record<string, number>>;
}

export interface OntologySearchResult {
  node: KnowledgeGraphNode;
  score: number;
  /** Which field carried the match. Absent for an empty query, where nothing was matched. */
  matched?: SearchMatchEvidence;
}

export interface MatchOntologyOptions {
  kinds?: ReadonlySet<string>;
  /**
   * At least one of the result node's projectIds must be in this set. Empty allows
   * every project, including nodes attached to none.
   */
  projectIds?: ReadonlySet<string>;
}

/**
 * Ontology node search. One pass: per filtered node up to k cached names, each an
 * O(|name|·|query|) literal or Hangul check, then the cached summary and the id normalised per
 * query; then O(m log m) over the m matches.
 * Scores: 7 exact name, 6 name prefix, 5 name substring, 4 Hangul-aware prefix, 3 Hangul-aware
 * substring (`shared/lib/search-match/hangul-match`), 2 summary, 1 id slug, 0 excluded. Names are the title and
 * every display name (`shared/lib/search-match/node-name-match`). The id matches its slug unless the query has a
 * colon. Every hit carries `matched`; equal scores keep the input order. An empty query returns the
 * first nodes in input order. Filters apply before scoring.
 */
export function matchOntologyNodes(
  query: string,
  nodes: readonly KnowledgeGraphNode[],
  limit = 30,
  options?: MatchOntologyOptions,
): OntologySearchPage {
  const kinds = options?.kinds;
  const projectIds = options?.projectIds;
  const hasKindFilter = kinds && kinds.size > 0;
  const hasProjectFilter = projectIds && projectIds.size > 0;

  const passesFilter = (node: KnowledgeGraphNode): boolean => {
    if (hasKindFilter && !kinds!.has(node.kind)) return false;
    return !hasProjectFilter || node.projectIds.some((pid) => projectIds!.has(pid));
  };

  const trimmed = normalizeForMatch(query);
  const matches: OntologySearchResult[] = [];
  const totalByKind: Record<string, number> = {};
  const keep = (match: OntologySearchResult) => {
    matches.push(match);
    totalByKind[match.node.kind] = (totalByKind[match.node.kind] ?? 0) + 1;
  };
  for (const node of nodes) {
    if (!passesFilter(node)) continue;
    if (trimmed === "") {
      keep({ node, score: 0 });
      continue;
    }

    const nameMatch = findNameMatch(node, trimmed);
    if (nameMatch) {
      keep({
        node,
        score: NAME_TIER_SCORE[nameMatch.tier],
        matched: { field: "name", text: nameMatch.name },
      });
      continue;
    }

    if (node.summary && summaryIncludes(node, trimmed)) {
      keep({ node, score: 2, matched: { field: "summary", text: node.summary } });
      continue;
    }

    const idText = idSearchText(node.id, trimmed);
    if (idText !== null && normalizeForMatch(idText).includes(trimmed)) {
      keep({ node, score: 1, matched: { field: "id", text: idText } });
    }
  }

  matches.sort((a, b) => b.score - a.score);

  return { results: matches.slice(0, limit), total: matches.length, totalByKind };
}

export interface ProjectSearchPage {
  results: ProjectSearchResult[];
  total: number;
}

export interface ProjectSearchResult {
  project: Project;
  score: number;
  matched?: SearchMatchEvidence;
}

/**
 * Project search, O(n · (names + prose fields)) normalised substring and Hangul checks per query,
 * then O(m log m) over the m matches. On the node matcher's ladder: 7 exact name or nameEn, 6 prefix, 5 substring, 4 and
 * 3 Hangul-aware, 2 description, tags, stack or category, 1 slug, 0 excluded. Same `normalizeForMatch`
 * (NFC, lowercase, whitespace) so decomposed Hangul matches. An empty query returns the limit by
 * updatedAt desc; ties by updatedAt desc.
 */
export function matchProjects(
  query: string,
  projects: readonly Project[],
  limit = 30,
): ProjectSearchPage {
  const trimmed = normalizeForMatch(query);
  if (trimmed === "") {
    return {
      total: projects.length,
      results: projects
        .slice()
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, limit)
        .map((project) => ({ project, score: 0 })),
    };
  }

  const matches = rankProjectMatches(projects, trimmed);
  return {
    results: matches
      .slice(0, limit)
      .map(({ project, score, field, text }) => ({ project, score, matched: { field, text } })),
    total: matches.length,
  };
}
