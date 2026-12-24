import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../../messages/ko.json";
import type { VaultDoc, VaultManifest } from "@/entities/docs-vault";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { NameFilterRequest } from "@/shared/lib/open-vault/open-vault-protocol";
import type { NameFilterReply } from "@/shared/lib/open-vault/tauri-open-vault";
import type { DocsTreeGroup, DocsTreeSort } from "@/widgets/docs-vault";
import type { DocumentCollection } from "@/shared/lib/open-vault/validation-protocol";
import type { AgentFilesUiModel } from "@/entities/agent-files";

/**
 * The answering side stands in for Rust: it keeps a document whose title, Korean name or slug holds
 * the query, answers at once unless held, and records every question.
 */
const answering = vi.hoisted(() => ({
  folder: "a",
  documents: [] as Array<{ slug: string; title: string; frontmatter?: Record<string, unknown> }>,
  /** The notes Rust says were written this week, the newest first. */
  recentNotes: [] as string[] | null,
  hold: false,
  failWith: null as string | null,
  /** The tree's newest question; unanswered, so its rows stand as the folder lists them. */
  orderAsked: null as string | null,
  asked: [] as Array<{ request: NameFilterRequest; answer: () => void; refuse: (code: string) => void }>,
}));

function keptBits(query: string): NameFilterReply["bits"] {
  const bits = new Uint8Array(Math.ceil(answering.documents.length / 8));
  answering.documents.forEach((doc, position) => {
    const names = [doc.title, doc.slug, String(doc.frontmatter?.display_ko ?? "")];
    if (names.some((name) => name.toLowerCase().includes(query.toLowerCase()))) bits[position >> 3] |= 1 << (position & 7);
  });
  return bits;
}

// The real state changes only with the insight, so the fake keeps one object per document list.
const revisionStates = new WeakMap<object, unknown>();
vi.mock("@/features/vault-ontology", () => ({
  useUntoldPhrase: () => () => "",
  useOntologyInsight: () => ({ insight: null }),
  useRecentNotes: () => answering.recentNotes,
  useFolderAnswerState: (_input: string, _ask: unknown, exact: string) => {
    answering.orderAsked = exact;
    return { value: null, waiting: false };
  },
  useOpenVaultRevisionState: () => {
    const known = revisionStates.get(answering.documents);
    if (known) return known;
    const state = {
      status: "acknowledged",
      revision: { identity: { openId: 1, revision: 1 }, nodes: [], documents: answering.documents, projects: [], renew: async () => false },
    };
    revisionStates.set(answering.documents, state);
    return state;
  },
}));
vi.mock("@/entities/vault-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session")>()),
  useVaultSessionIdentityScope: () => answering.folder,
}));
vi.mock("@/shared/lib/open-vault/tauri-open-vault", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/open-vault/tauri-open-vault")>()),
  filterOpenVaultNames: (request: NameFilterRequest) =>
    new Promise<NameFilterReply>((resolve, reject) => {
      const answer = () =>
        resolve({ stamp: request.stamp, count: answering.documents.length, bits: keptBits(request.query) });
      const refuse = (code: string) => reject(codedFailure(code));
      answering.asked.push({ request, answer, refuse });
      if (answering.failWith) refuse(answering.failWith);
      else if (!answering.hold) answer();
    }),
}));

const { DocsSidebarBody } = await import("./DocsSidebarBody");

beforeEach(() => {
  answering.folder = "a";
  answering.recentNotes = [];
  answering.hold = false;
  answering.failWith = null;
  answering.asked.length = 0;
});

function makeDoc(
  slug: string,
  title: string,
  updatedAt: string,
  frontmatter: Record<string, unknown> = {},
): VaultDoc {
  return {
    slug,
    path: `${slug}.md`,
    title,
    tags: [],
    frontmatter,
    updatedAt,
    linksOut: [],
  };
}

function makeManifest(docs: VaultDoc[]): VaultManifest {
  return {
    version: "1",
    generatedAt: new Date().toISOString(),
    docs,
    backlinkSources: {},
    tags: {},
    tree: { name: "root", path: "", type: "dir" },
  };
}

function flatTree(docs: VaultDoc[]): VaultManifest["tree"] {
  return {
    name: "root",
    path: "",
    type: "dir",
    children: docs.map((doc) => ({ name: doc.slug, path: doc.path, type: "doc", slug: doc.slug, title: doc.title })),
  };
}

/** The tree's one live region, which carries the count, the wait or the failure. */
async function statusSays(text: string) {
  await waitFor(() => expect(screen.getByTestId("docs-tree-filter-status")).toHaveTextContent(text));
}

function renderSidebar(
  docs: VaultDoc[],
  overrides: {
    canCreateNewDoc?: boolean;
    agentFiles?: AgentFilesUiModel | null;
    sort?: DocsTreeSort;
    group?: DocsTreeGroup;
    tree?: VaultManifest["tree"];
    collection?: DocumentCollection;
    collectionCounts?: Record<DocumentCollection, number>;
    showCollectionChooser?: boolean;
    showCreateDocument?: boolean;
    activeTag?: string;
    tags?: Record<string, string[]>;
    visibleSlugs?: string[];
  } = {},
) {
  const manifest = makeManifest(docs);
  answering.documents = docs;
  if (overrides.tags) manifest.tags = overrides.tags;
  if (overrides.tree) manifest.tree = overrides.tree;
  const onSelect = vi.fn();
  const onCreateNewDoc = vi.fn();
  const onSortChange = vi.fn();
  const onGroupChange = vi.fn();
  // A fresh element each call, so a rerender reaches the sidebar.
  const ui = () => (
    <IntlProvider locale="ko" messages={koMessages}>
      <DocsSidebarBody
        toReview={null}
        pinnedSlugs={[]}
        recentSlugs={[]}
        selectedSlug={null}
        docsBySlug={new Map(docs.map((d) => [d.slug, d]))}
        activeTag={overrides.activeTag ?? null}
        manifest={manifest}
        collection={overrides.collection ?? "guides"}
        collectionCounts={
          overrides.collectionCounts ?? {
            all: docs.length,
            guides: docs.length,
            ontology: 0,
          }
        }
        showCollectionChooser={overrides.showCollectionChooser}
        showCreateDocument={overrides.showCreateDocument}
        visibleDocSlugs={new Set(overrides.visibleSlugs ?? docs.map((d) => d.slug))}
        onSelect={onSelect}
        onCollectionChange={() => {}}
        onTogglePin={() => {}}
        onTagSelect={() => {}}
        onCreateNewDoc={onCreateNewDoc}
        canCreateNewDoc={overrides.canCreateNewDoc ?? true}
        sort={overrides.sort ?? "name"}
        group={overrides.group ?? "folders"}
        onSortChange={onSortChange}
        onGroupChange={onGroupChange}
        agentFiles={overrides.agentFiles ?? null}
      />
    </IntlProvider>
  );
  const view = render(ui());
  return { ...view, ui, onSelect, onCreateNewDoc, onSortChange, onGroupChange };
}

describe("DocsSidebarBody search answers that arrive late", () => {
  it("draws the tree of the answered query while a newer one is out", async () => {
    const docs = [
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "주문 문서", new Date().toISOString()),
    ];
    renderSidebar(docs, { tree: flatTree(docs) });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    const search = screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder);
    fireEvent.change(search, { target: { value: "결제" } });
    await statusSays("검색 결과 1개");
    answering.hold = true;
    fireEvent.change(search, { target: { value: "주문" } });
    const tree = screen.getByTestId("docs-vault-tree");
    expect(tree).toHaveAttribute("data-answered-query", "결제");
    expect(tree).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("결제 문서")).toBeInTheDocument();
    expect(screen.queryByText("주문 문서")).not.toBeInTheDocument();
    await act(async () => answering.asked.at(-1)?.answer());
    expect(tree).toHaveAttribute("data-answered-query", "주문");
    expect(screen.getByText("주문 문서")).toBeInTheDocument();
  });

  it("counts as recently changed only documents the open list holds", () => {
    const docs = ["guide", "payment", "order"].map((slug) => makeDoc(slug, slug, new Date().toISOString()));
    answering.recentNotes = ["guide", "order"];
    renderSidebar(docs, { tree: flatTree(docs), visibleSlugs: ["payment", "order"] });
    fireEvent.click(screen.getByTestId("docs-sidebar-recently-changed-toggle"));
    expect(screen.getByTestId("docs-sidebar-recently-changed-toggle")).toHaveTextContent("1");
    expect(screen.getByTestId("docs-sidebar-recently-changed-list")).toHaveTextContent("order");
    expect(screen.getByTestId("docs-sidebar-recently-changed-list")).not.toHaveTextContent("guide");
  });

  it("keeps the recently changed row in place while Git is asked, and with nothing to list", () => {
    const docs = [makeDoc("payment", "payment", new Date().toISOString())];
    answering.recentNotes = null;
    const { rerender, ui } = renderSidebar(docs, { tree: flatTree(docs) });
    const row = screen.getByTestId("docs-sidebar-recently-changed-toggle");
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent("최근 바뀐 문서 · …");
    answering.recentNotes = [];
    rerender(ui());
    expect(screen.getByTestId("docs-sidebar-recently-changed-toggle")).toBe(row);
    expect(row).toHaveTextContent("최근 바뀐 문서 · 0");
  });

  it("drops the answered tree in the commit the folder changes, and asks nothing for a cleared field", async () => {
    const docs = [
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "주문 문서", new Date().toISOString()),
    ];
    const view = renderSidebar(docs, { tree: flatTree(docs) });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    const search = screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder);
    fireEvent.change(search, { target: { value: "결제" } });
    await statusSays("검색 결과 1개");
    answering.hold = true;
    answering.folder = "b";
    view.rerender(view.ui());
    const tree = screen.getByTestId("docs-vault-tree");
    expect(tree).not.toHaveAttribute("data-answered-query");
    expect(screen.getByTestId("docs-tree-filter-status")).toHaveTextContent(/^$/);
    expect(screen.getByText("주문 문서")).toBeInTheDocument();
    await act(async () => answering.asked.at(-1)?.answer());
    expect(tree).toHaveAttribute("data-answered-query", "결제");

    const asked = answering.asked.length;
    fireEvent.change(search, { target: { value: "" } });
    expect(tree).not.toHaveAttribute("data-answered-query");
    expect(screen.getByText("주문 문서")).toBeInTheDocument();
    expect(answering.asked).toHaveLength(asked);
  });
});
