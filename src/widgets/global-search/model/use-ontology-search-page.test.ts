import { act, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { OpenVaultRevision } from "@/features/vault-ontology";
import type { SearchReply, SearchRequest } from "@/shared/lib/open-vault/open-vault-protocol";

const asked: Array<{ request: SearchRequest; answer: (reply: SearchReply) => void; refuse: (code: string) => void }> = [];

vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  searchOpenVault: (request: SearchRequest) =>
    new Promise<SearchReply>((answer, refuse) => {
      asked.push({ request, answer, refuse });
    }),
}));

const { useOntologySearchPage } = await import("./use-ontology-search-page");

function node(id: string, title: string, kind = "capability"): KnowledgeGraphNode {
  return { id, title, kind, projectIds: [], evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: "test" };
}

const nodes = [node("capability:order", "Order flow"), node("capability:shop", "Shop"), node("document:notes", "Order notes", "document")];
const drawnNodes = nodes.slice(0, 2);
const revision: OpenVaultRevision = { identity: { openId: 3, revision: 2 }, nodes, documents: [] };
const NO_FILTER: ReadonlySet<string> = new Set();

function reply(request: SearchRequest, node: number): SearchReply {
  return {
    stamp: request.stamp,
    rows: [{ node, score: 6, matched: { field: "name", text: nodes[node]?.title ?? "" } }],
    total: 1,
    totalByKind: { capability: 1 },
  };
}

function render(initialQuery: string, withRevision: OpenVaultRevision | null) {
  return renderHook(
    ({ query }) =>
      useOntologySearchPage({ query, nodes, drawnNodes, kinds: NO_FILTER, projectIds: NO_FILTER, limit: 20, revision: withRevision }),
    { initialProps: { query: initialQuery } },
  );
}

describe("useOntologySearchPage", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  it("ranks the drawn nodes itself when Rust holds no revision of them", () => {
    const { result } = render("order", null);
    expect(asked).toHaveLength(0);
    expect(result.current.results.map((row) => row.node.id)).toEqual(["capability:order"]);
  });

  it("shows the newest reply from Rust and drops one that answers an older keystroke", async () => {
    const { result, rerender } = render("or", revision);
    expect(asked[0]?.request.stamp).toMatchObject({ openId: 3, revision: 2 });
    expect(asked[0]?.request.kinds).not.toContain("document");
    rerender({ query: "sho" });
    const [older, newer] = asked;
    act(() => newer?.answer(reply(newer.request, 1)));
    await waitFor(() => expect(result.current.results.map((row) => row.node.id)).toEqual(["capability:shop"]));
    act(() => older?.answer(reply(older.request, 0)));
    await Promise.resolve();
    expect(result.current.results.map((row) => row.node.id)).toEqual(["capability:shop"]);
  });

  it("ranks by itself again once Rust fails a search, instead of keeping Rust's older rows", async () => {
    const { result, rerender } = render("order", revision);
    act(() => asked[0]?.answer(reply(asked[0].request, 1)));
    await waitFor(() => expect(result.current.results[0]?.node.id).toBe("capability:shop"));
    rerender({ query: "order flow" });
    act(() => asked[1]?.refuse("search-failed"));
    await waitFor(() => expect(result.current.results[0]?.node.id).toBe("capability:order"));
  });
});
