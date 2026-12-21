import { useCallback, useMemo } from "react";
import { isGraphDrawnKind, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import type { OpenVaultRevision, OpenVaultRevisionState } from "@/features/vault-ontology";
import {
  NODE_KINDS,
  type FilterKeyName,
  type GitLook,
  type NodeKind,
  type OfferedRow,
  type RankProjectsReply,
  type SearchFilters,
  type SearchReply,
  type SetAsideRow,
  type ShownName,
  type ValueCountRow,
} from "@/shared/lib/open-vault/open-vault-protocol";
import { askOnSnapshot } from "@/shared/lib/open-vault/ask-on-snapshot";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { rankOpenVaultProjects, searchOpenVault } from "@/shared/lib/open-vault/tauri-open-vault";
import { isOutdatedCode, useHeldAnswer, type HeldAnswerState } from "@/shared/lib/open-vault/use-held-answer";
import { codedFailure, failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { OntologySearchPage, ProjectSearchPage } from "../lib/search-rows";

/** The kinds the map draws, which a search without a kind filter keeps to. */
const DRAWN_KINDS: readonly NodeKind[] = NODE_KINDS.filter((kind) => isGraphDrawnKind(kind));

/** Concept rows and project rows of one input, which the palette swaps in together. */
export interface PaletteAnswer {
  /** The query the rows answer, as typed. */
  query: string;
  concepts: OntologySearchPage;
  projects: ProjectSearchPage;
  /** The code the projects' half failed with, whose rows are then missing; `null` when it answered. */
  projectsFailure: string | null;
  /** What the map's filters added to the reply; absent off the map. */
  narrowed?: NarrowedParts;
}

/** The map's filters as Rust answered them: the head's total, the opened pill's counts, the offered row. */
export interface NarrowedParts {
  /** Every concept of the revision: the head's "{shown} of {total}". */
  conceptCount: number;
  /** The pill whose values `counts` counts. */
  countKey: FilterKeyName | null;
  counts: readonly ValueCountRow[] | null;
  offered: OfferedRow | null;
  setAside: readonly SetAsideRow[];
}

/** The map palette's additions to a search; Rust decides each (`open_vault_search`). */
export interface PaletteNarrowing {
  filters: SearchFilters;
  count: FilterKeyName | null;
  /** Shown names for the offered row; sent only with typed words. */
  offer: readonly ShownName[] | null;
  git: GitLook;
  /** Raised when Git finishes its read, so Changed and Code changed are asked again. */
  gitRead: boolean;
}

interface PaletteSearchInput {
  /** Closed, nothing is asked and nothing is held. */
  open: boolean;
  query: string;
  kinds: ReadonlySet<string>;
  projectIds: ReadonlySet<string>;
  /** Projects ranked beside the concepts; `null` lists none. */
  projects: readonly Project[] | null;
  limit: number;
  /** The open folder, whose change drops what is held. */
  folderScope: string;
  /** Where Rust stands on the folder's concepts. */
  revisionState: OpenVaultRevisionState;
  /** With no concept to search, nothing is asked. */
  hasConcepts: boolean;
  /** The map's filters; absent, the request is today's. */
  narrowing?: PaletteNarrowing | null;
}

function conceptPageOf(reply: SearchReply, nodes: readonly KnowledgeGraphNode[]): OntologySearchPage {
  return {
    results: reply.rows.flatMap((row) => {
      const node = nodes[row.node];
      if (!node) return [];
      return [{ node, score: row.score, ...(row.matched ? { matched: row.matched } : {}) }];
    }),
    total: reply.total,
    totalByKind: reply.totalByKind,
  };
}

function projectPageOf(reply: RankProjectsReply, projects: readonly Project[]): ProjectSearchPage {
  return {
    results: reply.rows.flatMap((row) => {
      const project = projects[row.project];
      if (!project) return [];
      return [{ project, score: row.score, matched: { field: row.field, text: row.text } }];
    }),
    total: reply.total,
  };
}

/** Recency is the screen's order for an empty query, so Rust is not asked for it. */
function recentProjectPage(projects: readonly Project[], limit: number): ProjectSearchPage {
  return {
    total: projects.length,
    results: projects
      .slice()
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map((project) => ({ project, score: 0 })),
  };
}

async function askProjects(revision: OpenVaultRevision, query: string, limit: number): Promise<ProjectSearchPage> {
  const reply = await askOnSnapshot(revision, async (identity) => {
    const request = nextRequestNumber("projects");
    const answered = await rankOpenVaultProjects({ stamp: { ...identity, request }, query, limit });
    if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure("cancelled");
    return answered;
  });
  return projectPageOf(reply, revision.projects);
}

/** The projects' half of one input. It fails alone, so a failed ranking never takes the concepts with it. */
async function projectsHalfOf(
  revision: OpenVaultRevision,
  query: string,
  projects: readonly Project[] | null,
  limit: number,
): Promise<Pick<PaletteAnswer, "projects" | "projectsFailure">> {
  if (!projects) return { projects: EMPTY_PROJECT_PAGE, projectsFailure: null };
  if (query.trim() === "") return { projects: recentProjectPage(projects, limit), projectsFailure: null };
  try {
    return { projects: await askProjects(revision, query, limit), projectsFailure: null };
  } catch (error) {
    const code = failureCodeOf(error) ?? "search-failed";
    // A newer input answers instead of this one, both halves together.
    if (isOutdatedCode(code)) throw error;
    return { projects: EMPTY_PROJECT_PAGE, projectsFailure: code };
  }
}

function narrowedOf(reply: SearchReply, narrowing: PaletteNarrowing): NarrowedParts {
  return {
    conceptCount: reply.conceptCount,
    countKey: narrowing.count,
    counts: reply.counts ?? null,
    offered: reply.offered ?? null,
    setAside: reply.setAside ?? [],
  };
}

async function askConcepts(
  revision: OpenVaultRevision,
  query: string,
  kinds: ReadonlySet<string>,
  projectIds: ReadonlySet<string>,
  limit: number,
  narrowing: PaletteNarrowing | null,
): Promise<{ page: OntologySearchPage; narrowed?: NarrowedParts }> {
  const reply = await askOnSnapshot(revision, async (identity) => {
    const request = nextRequestNumber("search");
    const answered = await searchOpenVault({
      stamp: { ...identity, request },
      query,
      kinds: kinds.size > 0 ? ([...kinds] as NodeKind[]) : [...DRAWN_KINDS],
      projectIds: [...projectIds],
      limit,
      ...(narrowing
        ? {
            filters: narrowing.filters,
            ...(narrowing.count ? { count: narrowing.count } : {}),
            ...(narrowing.offer && query.trim() !== "" ? { offer: [...narrowing.offer] } : {}),
            git: narrowing.git,
          }
        : {}),
    });
    if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure("cancelled");
    return answered;
  });
  const page = conceptPageOf(reply, revision.nodes);
  return narrowing ? { page, narrowed: narrowedOf(reply, narrowing) } : { page };
}

/** The filters as the held answer compares them; `""` for none, so a plain input keys as today. */
export function narrowingKeyOf(narrowing: PaletteNarrowing | null | undefined): string {
  if (!narrowing) return "";
  return JSON.stringify([narrowing.filters, narrowing.count, narrowing.offer !== null, narrowing.git.look, narrowing.gitRead]);
}

/** One input as the held answer compares it: the field and both chip rows. */
export function inputKeyOf(query: string, kinds: ReadonlySet<string>, projectIds: ReadonlySet<string>, narrowing = ""): string {
  return JSON.stringify(narrowing === "" ? [query, [...kinds].sort(), [...projectIds].sort()] : [query, [...kinds].sort(), [...projectIds].sort(), narrowing]);
}

/** The input of an empty field with no chip pressed: the palette's recent rows. */
export const RECENT_INPUT = inputKeyOf("", new Set(), new Set());

/** The field's text an input key was made of. */
export function queryOfInput(input: string): string {
  const [query] = JSON.parse(input) as [string];
  return query;
}

/**
 * The palette's rows: Rust ranks the concepts (`open_vault_search`) and the projects
 * (`open_vault_rank_projects`) of one input, and both swap in together. The rows of the last answer
 * stay until the current input is answered; a refused snapshot or a failed concept search is held
 * as a failure until the next answer, a failed project ranking only leaves its rows out.
 */
export function useOntologySearchPage({
  open,
  query,
  kinds,
  projectIds,
  projects,
  limit,
  folderScope,
  revisionState,
  hasConcepts,
  narrowing = null,
}: PaletteSearchInput): HeldAnswerState<PaletteAnswer> {
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const narrowingKey = narrowingKeyOf(narrowing);
  const input = open && hasConcepts ? inputKeyOf(query, kinds, projectIds, narrowingKey) : null;
  const ask = useMemo(
    () =>
      revision === null
        ? null
        : async (): Promise<PaletteAnswer> => {
            const [concepts, projectsHalf] = await Promise.all([
              askConcepts(revision, query, kinds, projectIds, limit, narrowing),
              projectsHalfOf(revision, query, projects, limit),
            ]);
            return { query, concepts: concepts.page, ...projectsHalf, ...(concepts.narrowed ? { narrowed: concepts.narrowed } : {}) };
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the narrowing is asked by its key, not its identity.
    [revision, query, kinds, projectIds, projects, limit, narrowingKey],
  );
  const resendSnapshot = revisionState.status === "refused" ? revisionState.resendSnapshot : undefined;
  const beforeAskAgain = useCallback(() => resendSnapshot?.(), [resendSnapshot]);
  return useHeldAnswer({
    input,
    scope: folderScope,
    ask,
    refusal: revisionState.status === "refused" ? revisionState.code : null,
    beforeAskAgain,
  });
}

const EMPTY_PROJECT_PAGE: ProjectSearchPage = { results: [], total: 0 };
