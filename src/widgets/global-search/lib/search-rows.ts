import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";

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

export interface ProjectSearchPage {
  results: ProjectSearchResult[];
  total: number;
}

export interface ProjectSearchResult {
  project: Project;
  score: number;
  matched?: SearchMatchEvidence;
}
