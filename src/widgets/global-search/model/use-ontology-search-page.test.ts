// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import type { OpenVaultRevision, OpenVaultRevisionState } from "@/features/vault-ontology";
import type {
  RankProjectsReply,
  RankProjectsRequest,
  SearchReply,
  SearchRequest,
} from "@/shared/lib/open-vault/open-vault-protocol";
import { codedFailure } from "@/shared/lib/failures/failure-code";

const searches: Array<{ request: SearchRequest; answer: (reply: SearchReply) => void; refuse: (error: unknown) => void }> = [];
const rankings: RankProjectsRequest[] = [];
const rankingRefusal = { code: null as string | null };

vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  searchOpenVault: (request: SearchRequest) =>
    new Promise<SearchReply>((answer, refuse) => {
      searches.push({ request, answer, refuse });
    }),
  rankOpenVaultProjects: async (request: RankProjectsRequest): Promise<RankProjectsReply> => {
    rankings.push(request);
    if (rankingRefusal.code) throw codedFailure(rankingRefusal.code);
    return { stamp: request.stamp, rows: [{ project: 1, score: 7, field: "name", source: "name", text: "Shop" }], total: 1 };
  },
}));

const { useOntologySearchPage, queryOfInput } = await import("./use-ontology-search-page");

function node(id: string, title: string, kind = "capability"): KnowledgeGraphNode {
  return { id, title, kind, projectIds: [], evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: "test" };
}

function project(slug: string, name: string, updatedAt: number): Project {
  return {
    slug,
    name,
    description: "",
    tags: [],
    stack: [],
    links: [],
    dependencies: [],
    screenshots: [],
    createdAt: new Date(0),
    updatedAt: new Date(updatedAt),
  };
}

const nodes = [node("capability:order", "Order flow"), node("capability:shop", "Shop")];
const projects = [project("order", "Order", 1), project("shop", "Shop", 2)];
const revision: OpenVaultRevision = { identity: { openId: 3, revision: 2 }, nodes, documents: [], projects, renew: async () => false };
const acknowledged: OpenVaultRevisionState = { status: "acknowledged", revision };
const NO_FILTER: ReadonlySet<string> = new Set();

function reply(request: SearchRequest, position: number): SearchReply {
  return {
    stamp: request.stamp,
    rows: [{ node: position, score: 6, matched: { field: "name", text: nodes[position]?.title ?? "" } }],
    total: 1,
    totalByKind: { capability: 1 },
    conceptCount: nodes.length,
  };
}

function render(query: string, revisionState: OpenVaultRevisionState = acknowledged, open = true) {
  return renderHook(
    (props: { query: string; revisionState: OpenVaultRevisionState; open: boolean }) =>
      useOntologySearchPage({
        open: props.open,
        query: props.query,
        kinds: NO_FILTER,
        projectIds: NO_FILTER,
        projects,
        limit: 20,
        folderScope: "folder",
        revisionState: props.revisionState,
        hasConcepts: true,
      }),
    { initialProps: { query, revisionState, open } },
  );
}

describe("useOntologySearchPage", () => {
  beforeEach(() => {
    searches.length = 0;
    rankings.length = 0;
    rankingRefusal.code = null;
  });

  it("answers with the concepts alone when only the project ranking fails", async () => {
    rankingRefusal.code = "search-failed";
    const { result } = render("sho");
    await act(async () => searches[0]?.answer(reply(searches[0].request, 1)));
    const held = result.current.held;
    if (held?.status !== "answered") throw new Error("the concepts were not answered");
    expect(held.value.concepts.results.map((row) => row.node.id)).toEqual(["capability:shop"]);
    expect(held.value.projectsFailure).toBe("search-failed");
  });

  it("sends a snapshot refused as stale once more and repeats each request once", async () => {
    const renewed: OpenVaultRevision = {
      ...revision,
      renew: vi.fn(async () => {
        renewed.identity = { openId: 3, revision: 5 };
        return true;
      }),
    };
    const { result } = render("sho", { status: "acknowledged", revision: renewed });
    await act(async () => searches[0]?.refuse(codedFailure("stale-revision")));
    expect(renewed.renew).toHaveBeenCalledTimes(1);
    expect(searches.map((search) => search.request.stamp.revision)).toEqual([2, 5]);
    await act(async () => searches[1]?.answer(reply(searches[1].request, 1)));
    expect(result.current.held?.status).toBe("answered");
  });

  it("asks Rust for the drawn kinds of the snapshot and swaps concepts and projects in together", async () => {
    const { result } = render("sho");
    expect(searches[0]?.request.stamp).toMatchObject({ openId: 3, revision: 2 });
    expect(searches[0]?.request.kinds).not.toContain("document");
    expect(result.current.held).toBeNull();
    await act(async () => searches[0]?.answer(reply(searches[0].request, 1)));
    await waitFor(() => expect(result.current.held?.status).toBe("answered"));
    const held = result.current.held;
    if (held?.status !== "answered") throw new Error("no answer");
    expect(held.value.concepts.results.map((row) => row.node.id)).toEqual(["capability:shop"]);
    expect(held.value.projects.results.map((row) => row.project.slug)).toEqual(["shop"]);
    expect(held.value.projectsFailure).toBeNull();
    // The projects stay in the snapshot: a keystroke carries none of them.
    expect(rankings).toEqual([{ stamp: { openId: 3, revision: 2, request: rankings[0]?.stamp.request }, query: "sho", limit: 20 }]);
  });

  it("keeps the last answer while a newer input is out, and never draws the older reply after it", async () => {
    const { result, rerender } = render("or");
    await act(async () => searches[0]?.answer(reply(searches[0].request, 0)));
    rerender({ query: "sho", revisionState: acknowledged, open: true });
    expect(result.current.behind).toBe(true);
    expect(result.current.held?.status === "answered" && result.current.held.value.query).toBe("or");
    rerender({ query: "shop", revisionState: acknowledged, open: true });
    const [, older, newer] = searches;
    await act(async () => newer?.answer(reply(newer.request, 1)));
    await act(async () => older?.answer(reply(older.request, 0)));
    expect(result.current.behind).toBe(false);
    expect(result.current.held?.status === "answered" && result.current.held.value.query).toBe("shop");
  });

  it("lists projects by recency for an empty field without asking Rust to rank them", async () => {
    const { result } = render("");
    await act(async () => searches[0]?.answer(reply(searches[0].request, 0)));
    await waitFor(() => expect(result.current.held?.status).toBe("answered"));
    const held = result.current.held;
    if (held?.status !== "answered") throw new Error("no answer");
    expect(held.value.projects.results.map((row) => row.project.slug)).toEqual(["shop", "order"]);
    expect(rankings).toHaveLength(0);
    expect(queryOfInput(held.input)).toBe("");
  });

  it("holds a failure with its code until the next answer", async () => {
    const { result, rerender } = render("order");
    await act(async () => searches[0]?.refuse(codedFailure("search-failed")));
    expect(result.current.held).toMatchObject({ status: "failed", code: "search-failed" });
    rerender({ query: "order f", revisionState: acknowledged, open: true });
    expect(searches).toHaveLength(2);
    expect(result.current.held).toMatchObject({ status: "failed" });
    await act(async () => searches[1]?.answer(reply(searches[1].request, 0)));
    expect(result.current.held?.status).toBe("answered");
  });

  it("holds a refused snapshot as a failure and sends it again before asking again", () => {
    const resendSnapshot = vi.fn();
    const { result } = render("order", { status: "refused", code: "no-runtime", resendSnapshot });
    expect(searches).toHaveLength(0);
    expect(result.current.held).toMatchObject({ status: "failed", code: "no-runtime" });
    act(() => result.current.askAgain());
    expect(resendSnapshot).toHaveBeenCalledTimes(1);
  });

  it("asks nothing and holds nothing while closed", () => {
    const { result } = render("order", acknowledged, false);
    expect(searches).toHaveLength(0);
    expect(result.current.held).toBeNull();
    expect(result.current.behind).toBe(false);
  });
});
