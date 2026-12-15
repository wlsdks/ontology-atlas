import { useCallback, useMemo } from "react";
import { isGraphDrawnKind, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import type { OpenVaultRevision, OpenVaultRevisionState } from "@/features/vault-ontology";
import { NODE_KINDS, type NodeKind, type RankProjectsReply, type SearchReply } from "@/shared/lib/open-vault/open-vault-protocol";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { rankOpenVaultProjects, searchOpenVault } from "@/shared/lib/open-vault/tauri-open-vault";
import { useHeldAnswer, type HeldAnswerState } from "@/shared/lib/open-vault/use-held-answer";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { projectCardOf } from "@/shared/lib/search-match/project-card";
import type { OntologySearchPage, ProjectSearchPage } from "../lib/search-rows";

/** The kinds the map draws, which a search without a kind filter keeps to. */
const DRAWN_KINDS: readonly NodeKind[] = NODE_KINDS.filter((kind) => isGraphDrawnKind(kind));

/** Concept rows and project rows of one input, which the palette swaps in together. */
export interface PaletteAnswer {
  /** The query the rows answer, as typed. */
  query: string;
  concepts: OntologySearchPage;
  projects: ProjectSearchPage;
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

function projectPageOf(reply: RankProjectsReply, projects: readonly Project[], limit: number): ProjectSearchPage {
  return {
    results: reply.rows.slice(0, limit).flatMap((row) => {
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

async function askProjects(query: string, projects: readonly Project[], limit: number): Promise<ProjectSearchPage> {
  if (query.trim() === "") return recentProjectPage(projects, limit);
  const request = nextRequestNumber("projects");
  const reply = await rankOpenVaultProjects({ request, query, projects: projects.map(projectCardOf) });
  return projectPageOf(reply, projects, limit);
}

async function askConcepts(
  revision: OpenVaultRevision,
  query: string,
  kinds: ReadonlySet<string>,
  projectIds: ReadonlySet<string>,
  limit: number,
): Promise<OntologySearchPage> {
  const { identity } = revision;
  const request = nextRequestNumber("search");
  const reply = await searchOpenVault({
    stamp: { openId: identity.openId, revision: identity.revision, request },
    query,
    kinds: kinds.size > 0 ? ([...kinds] as NodeKind[]) : [...DRAWN_KINDS],
    projectIds: [...projectIds],
    limit,
  });
  if (!replyIsCurrent(identity, request, reply.stamp)) throw codedFailure("cancelled");
  return conceptPageOf(reply, revision.nodes);
}

/** One input as the held answer compares it: the field and both chip rows. */
export function inputKeyOf(query: string, kinds: ReadonlySet<string>, projectIds: ReadonlySet<string>): string {
  return JSON.stringify([query, [...kinds].sort(), [...projectIds].sort()]);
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
 * stay until the current input is answered; a refused snapshot or a failed search is held as a
 * failure until the next answer.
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
}: PaletteSearchInput): HeldAnswerState<PaletteAnswer> {
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const input = open && hasConcepts ? inputKeyOf(query, kinds, projectIds) : null;
  const ask = useMemo(
    () =>
      revision === null
        ? null
        : async (): Promise<PaletteAnswer> => {
            const [concepts, projectPage] = await Promise.all([
              askConcepts(revision, query, kinds, projectIds, limit),
              projects ? askProjects(query, projects, limit) : Promise.resolve(EMPTY_PROJECT_PAGE),
            ]);
            return { query, concepts, projects: projectPage };
          },
    [revision, query, kinds, projectIds, projects, limit],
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
