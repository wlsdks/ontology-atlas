import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
  recentNotes: [] as string[],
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
        reviewQueue={[]}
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

describe("DocsSidebarBody recently changed docs section", () => {
  const written = new Date(0).toISOString();

  it("is collapsed by default and lists the notes Rust named, in its order, when opened", () => {
    answering.recentNotes = ["c", "a"];
    renderSidebar([makeDoc("a", "First Doc", written), makeDoc("b", "Old Doc", written), makeDoc("c", "Newest Doc", written)]);

    expect(screen.queryByTestId("docs-sidebar-recently-changed-list")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("docs-sidebar-recently-changed-toggle"));
    const rows = within(screen.getByTestId("docs-sidebar-recently-changed-list")).getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual(["Newest Doc", "First Doc"]);
  });

  it("hides the strip entirely when nothing was written this week", () => {
    renderSidebar([makeDoc("b", "Old Doc", written)]);
    expect(screen.queryByTestId("docs-sidebar-recently-changed-toggle")).not.toBeInTheDocument();
  });

  it("toggling the header expands and re-collapses the list", () => {
    answering.recentNotes = ["a"];
    renderSidebar([makeDoc("a", "Recent Doc", written)]);
    const toggle = screen.getByTestId("docs-sidebar-recently-changed-toggle");
    expect(screen.queryByTestId("docs-sidebar-recently-changed-list")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByTestId("docs-sidebar-recently-changed-list")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.queryByTestId("docs-sidebar-recently-changed-list")).not.toBeInTheDocument();
  });

  it("clicking a doc in the strip calls onSelect with its slug", () => {
    answering.recentNotes = ["a"];
    const { onSelect } = renderSidebar([makeDoc("a", "Recent Doc", written)]);
    fireEvent.click(screen.getByTestId("docs-sidebar-recently-changed-toggle"));
    fireEvent.click(screen.getByText("Recent Doc"));
    expect(onSelect).toHaveBeenCalledWith("a");
  });
});

describe("DocsSidebarBody icon row search toggle and count", () => {
  it("opens search from the toggle and shows the match count", async () => {
    renderSidebar([
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "주문 문서", new Date().toISOString()),
      makeDoc("ship", "배송 문서", new Date().toISOString()),
    ]);
    expect(
      screen.queryByPlaceholderText(
        koMessages.vaultWidgets.parts.sidebar.searchPlaceholder,
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    const search = screen.getByPlaceholderText(
      koMessages.vaultWidgets.parts.sidebar.searchPlaceholder,
    );
    fireEvent.change(search, { target: { value: "결제" } });
    await statusSays("검색 결과 1개");
    fireEvent.change(search, { target: { value: "결과 없는 검색어" } });
    await statusSays("검색 결과 0개");
  });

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

  it("names the wait in the count's place after 400 ms, not before", async () => {
    vi.useFakeTimers();
    try {
      answering.hold = true;
      renderSidebar([makeDoc("payment", "결제 문서", new Date().toISOString())]);
      fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
      fireEvent.change(screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder), {
        target: { value: "결제" },
      });
      act(() => vi.advanceTimersByTime(399));
      expect(screen.queryByTestId("docs-tree-filter-pending")).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId("docs-tree-filter-pending")).toHaveTextContent(
        koMessages.vaultWidgets.parts.sidebar.treeSearching,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the whole list with the failure and asks once more on Search again", async () => {
    answering.failWith = "search-failed";
    const docs = [
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "주문 문서", new Date().toISOString()),
    ];
    renderSidebar(docs, { tree: flatTree(docs) });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    fireEvent.change(screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder), {
      target: { value: "결제" },
    });
    const failed = await screen.findByTestId("docs-tree-filter-failed");
    expect(failed).toHaveAttribute("data-code", "search-failed");
    expect(failed).toHaveTextContent(koMessages.vaultWidgets.parts.sidebar.treeSearchFailed);
    expect(failed).not.toHaveTextContent("search-failed");
    expect(screen.getByText("주문 문서")).toBeInTheDocument();
    expect(screen.getAllByRole("status").filter((node) => node.textContent)).toHaveLength(1);
    answering.failWith = null;
    const askedBefore = answering.asked.length;
    fireEvent.click(screen.getByTestId("docs-tree-filter-again"));
    await statusSays("검색 결과 1개");
    expect(answering.asked.length).toBe(askedBefore + 1);
    expect(screen.queryByTestId("docs-tree-filter-failed")).not.toBeInTheDocument();
  });

  it("keeps the tag narrowing the list when the search fails", async () => {
    answering.failWith = "search-failed";
    const docs = [
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "주문 문서", new Date().toISOString()),
    ];
    renderSidebar(docs, { tree: flatTree(docs), activeTag: "test", tags: { test: ["order"] } });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    fireEvent.change(screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder), {
      target: { value: "결제" },
    });
    await screen.findByTestId("docs-tree-filter-failed");
    expect(screen.getByText("주문 문서")).toBeInTheDocument();
    expect(screen.queryByText("결제 문서")).not.toBeInTheDocument();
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

  it("matches the visible localized name and reports the same count", async () => {
    renderSidebar([
      makeDoc(
        "capabilities/local-vault",
        "Local vault and data sources",
        new Date().toISOString(),
        { display_ko: "로컬 볼트 및 데이터소스 관리" },
      ),
      makeDoc("capabilities/checkout", "Checkout", new Date().toISOString()),
    ]);

    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    fireEvent.change(
      screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder),
      { target: { value: "로컬" } },
    );

    await statusSays("검색 결과 1개");
  });

  it("keeps the search count visible with an active tag", async () => {
    renderSidebar([
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "결제 주문", new Date().toISOString()),
    ], { activeTag: "test", tags: { test: ["order"] }, visibleSlugs: ["payment"] });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    fireEvent.change(screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder), {
      target: { value: "결제" },
    });
    await statusSays("검색 결과 0개");
    expect(screen.getByText(/#test/)).toBeInTheDocument();
  });

  it("counts search results within both the active tag and visible collection", async () => {
    renderSidebar([
      makeDoc("payment", "결제 문서", new Date().toISOString()),
      makeDoc("order", "결제 주문", new Date().toISOString()),
      makeDoc("hidden", "결제 숨김", new Date().toISOString()),
    ], { activeTag: "test", tags: { test: ["payment", "hidden"] }, visibleSlugs: ["payment", "order"] });
    fireEvent.click(screen.getByTestId("docs-sidebar-search-toggle"));
    fireEvent.change(screen.getByPlaceholderText(koMessages.vaultWidgets.parts.sidebar.searchPlaceholder), {
      target: { value: "결제" },
    });
    await statusSays("검색 결과 1개");
  });

  it("shows the three collection icons and switches on click", () => {
    const onCollectionChange = vi.fn();
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsSidebarBody
          reviewQueue={[]}
        pinnedSlugs={[]}
          recentSlugs={[]}
          selectedSlug={null}
          docsBySlug={new Map()}
          activeTag={null}
          manifest={makeManifest([])}
          collection="guides"
          collectionCounts={{ all: 0, guides: 0, ontology: 0 }}
          visibleDocSlugs={new Set()}
          onSelect={() => {}}
          onCollectionChange={onCollectionChange}
          onTogglePin={() => {}}
          onTagSelect={() => {}}
          onCreateNewDoc={() => {}}
          canCreateNewDoc
          sort="name"
          group="folders"
          onSortChange={() => {}}
          onGroupChange={() => {}}
          agentFiles={null}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("docs-sidebar-collection-all")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-collection-guides")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-collection-ontology")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("docs-sidebar-collection-ontology"));
    expect(onCollectionChange).toHaveBeenCalledWith("ontology");
  });

  it("hides other collections in a fixed ontology scope", () => {
    renderSidebar([], { showCollectionChooser: false });

    expect(screen.queryByTestId("docs-sidebar-collection-all")).not.toBeInTheDocument();
    expect(screen.queryByTestId("docs-sidebar-collection-guides")).not.toBeInTheDocument();
    expect(screen.queryByTestId("docs-sidebar-collection-ontology")).not.toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-search-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-order-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-new-doc")).toBeInTheDocument();
  });

  /** The active chip states its own name, so the name is looked for on the chip. */
  it("shows the name of the active view", () => {
    const docs = [
      makeDoc("a", "A", new Date().toISOString()),
      makeDoc("b", "B", new Date().toISOString()),
      makeDoc("c", "C", new Date().toISOString()),
    ];
    renderSidebar(docs, {
      collection: "ontology",
      collectionCounts: { all: 3, guides: 1, ontology: 2 },
    });
    const active = screen.getByTestId("docs-sidebar-collection-ontology");
    expect(active).toHaveTextContent("지도 문서");
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(active).toHaveAttribute("role", "radio");
    // Only the active view speaks, so an unselected chip has no name.
    expect(screen.getByTestId("docs-sidebar-collection-all")).toHaveTextContent("");
    expect(screen.queryByText("전체 문서")).not.toBeInTheDocument();
  });

  it("shows the all-docs name on the active chip", () => {
    const docs = [
      makeDoc("a", "A", new Date().toISOString()),
      makeDoc("b", "B", new Date().toISOString()),
      makeDoc("c", "C", new Date().toISOString()),
    ];
    renderSidebar(docs, {
      collection: "all",
      collectionCounts: { all: 3, guides: 1, ontology: 2 },
    });
    const active = screen.getByTestId("docs-sidebar-collection-all");
    expect(active).toHaveTextContent("전체 문서");
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(active).toHaveAttribute("role", "radio");
    // The count stays in the accessible name so the label does not eat width.
    expect(active.getAttribute("aria-label")).toContain("3");
  });

  /** jsdom has no container queries. */
  it("draws the active name only when the row is wide enough", () => {
    const docs = [makeDoc("a", "A", new Date().toISOString())];
    renderSidebar(docs, {
      collection: "all",
      collectionCounts: { all: 1, guides: 1, ontology: 0 },
    });
    const label = screen.getByText("전체 문서");
    expect(label.className).toContain("hidden");
    expect(label.className).toMatch(/@min-\[\d+px\]\/docs-head:inline/);
    // The row, not the window, is the container: the pane renders at several widths in one viewport.
    const row = screen.getByTestId("docs-sidebar-head-row");
    expect(row.className).toContain("@container/docs-head");
    expect(screen.getByTestId("docs-sidebar-new-doc").parentElement?.className).toContain(
      "flex-none",
    );
  });

  it("renders no caption row without a query or tag", () => {
    renderSidebar([makeDoc("a", "A", new Date().toISOString())], {
      collection: "all",
      collectionCounts: { all: 1, guides: 0, ontology: 1 },
    });
    expect(screen.queryByText(/개$/)).not.toBeInTheDocument();
  });
});

describe("DocsSidebarBody agent files group", () => {
  const model: AgentFilesUiModel = {
    records: [
      { slug: "CLAUDE", path: "CLAUDE.md", kind: "instructions", tools: ["claude-code"], drift: ["missing-agents-import"] },
      { slug: "AGENTS", path: "AGENTS.md", kind: "instructions", tools: ["codex", "cursor", "gemini-cli"], drift: [] },
    ],
    driftCount: 1,
  };

  it("stays hidden when the vault does not include the repo root (agentFiles=null)", () => {
    renderSidebar([]);
    expect(screen.queryByTestId("docs-sidebar-agent-files")).not.toBeInTheDocument();
  });

  it("renders tool badges per file and an amber drift badge on drifted files", () => {
    renderSidebar([], { agentFiles: model });
    expect(screen.getByTestId("docs-sidebar-agent-files")).toBeInTheDocument();
    expect(screen.getByText("CLAUDE.md")).toBeInTheDocument();
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText("Codex · Cursor · Gemini CLI")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-agent-file-drift-CLAUDE")).toBeInTheDocument();
    expect(screen.queryByTestId("docs-sidebar-agent-file-drift-AGENTS")).not.toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-agent-files-drift-count")).toBeInTheDocument();
  });

  it("clicking a file opens it through the existing editor path (onSelect)", () => {
    const { onSelect } = renderSidebar([], { agentFiles: model });
    fireEvent.click(screen.getByText("AGENTS.md"));
    expect(onSelect).toHaveBeenCalledWith("AGENTS");
  });

  it("hides the drift count pill when everything is in sync", () => {
    renderSidebar([], {
      agentFiles: {
        records: [
          { slug: "CLAUDE", path: "CLAUDE.md", kind: "instructions", tools: ["claude-code"], drift: [] },
        ],
        driftCount: 0,
      },
    });
    expect(screen.queryByTestId("docs-sidebar-agent-files-drift-count")).not.toBeInTheDocument();
  });
});

describe("DocsSidebarBody new doc entry point", () => {
  it("hides creation in the exact-document compatibility reader", () => {
    renderSidebar([], { showCreateDocument: false });
    expect(screen.queryByTestId("docs-sidebar-new-doc")).not.toBeInTheDocument();
  });

  it("calls onCreateNewDoc when the tree-header new-doc button is enabled and clicked", () => {
    const { onCreateNewDoc } = renderSidebar([], { canCreateNewDoc: true });
    const button = screen.getByTestId("docs-sidebar-new-doc");
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(onCreateNewDoc).toHaveBeenCalledTimes(1);
  });

  /**
   * Pressable in the read-only sample, since `disabled` drops it from the Tab order; it leads to
   * opening a folder and says so in its label.
   */
  it("keeps the new-doc button reachable in read-only sample mode — it routes to what unblocks it", () => {
    const { onCreateNewDoc } = renderSidebar([], { canCreateNewDoc: false });
    const button = screen.getByTestId("docs-sidebar-new-doc");
    expect(button).toBeInTheDocument();
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onCreateNewDoc).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-label")).toMatch(/폴더/);
  });
});

describe("DocsSidebarBody list order menu", () => {
  // A miniature of the dogfood top level, where alphabetical order buried folders among documents.
  const tree: VaultManifest["tree"] = {
    name: "root",
    path: "",
    type: "dir",
    children: [
      { name: "architecture", path: "architecture.md", type: "doc", slug: "architecture", title: "Architecture" },
      {
        name: "archive",
        path: "archive",
        type: "dir",
        children: [
          { name: "old", path: "archive/old.md", type: "doc", slug: "archive/old", title: "Old note" },
        ],
      },
      { name: "backlog", path: "backlog.md", type: "doc", slug: "backlog", title: "Backlog" },
      {
        name: "benchmark",
        path: "benchmark",
        type: "dir",
        children: [
          { name: "run", path: "benchmark/run.md", type: "doc", slug: "benchmark/run", title: "Run" },
        ],
      },
    ],
  };
  const iso = new Date().toISOString();
  const docs = [
    makeDoc("architecture", "Architecture", iso),
    makeDoc("backlog", "Backlog", iso),
    makeDoc("archive/old", "Old note", iso),
    makeDoc("benchmark/run", "Run", iso),
  ];

  it("asks for the tree in the order chosen, folders by name unless told otherwise", () => {
    const { unmount } = renderSidebar(docs, { tree });
    expect(answering.orderAsked).toBe("documents-order ko folders name");
    unmount();
    renderSidebar(docs, { tree, sort: "recent", group: "docs" });
    expect(answering.orderAsked).toBe("documents-order ko docs recent");
  });

  it("starts closed and shows both axes when opened", () => {
    renderSidebar(docs, { tree });
    expect(screen.queryByTestId("docs-sidebar-order-menu")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("docs-sidebar-order-toggle"));
    expect(screen.getByTestId("docs-sidebar-order-menu")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-order-sort-recent")).toBeInTheDocument();
    expect(screen.getByTestId("docs-sidebar-order-group-docs")).toBeInTheDocument();
  });

  it("checks the chosen value in each axis", () => {
    renderSidebar(docs, { tree, sort: "recent", group: "docs" });
    fireEvent.click(screen.getByTestId("docs-sidebar-order-toggle"));
    expect(screen.getByTestId("docs-sidebar-order-sort-recent")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("docs-sidebar-order-sort-name")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("docs-sidebar-order-group-docs")).toHaveAttribute("aria-checked", "true");
  });

  it("changes only the chosen axis and closes the menu", () => {
    const { onSortChange, onGroupChange } = renderSidebar(docs, { tree });
    fireEvent.click(screen.getByTestId("docs-sidebar-order-toggle"));
    fireEvent.click(screen.getByTestId("docs-sidebar-order-sort-recent"));
    expect(onSortChange).toHaveBeenCalledWith("recent");
    expect(onGroupChange).not.toHaveBeenCalled();
    // "Closed" means inert during the `Surface` exit window, not unmounted at once.
    const menu = screen.getByTestId("docs-sidebar-order-menu");
    expect(menu).toHaveAttribute("data-surface-state", "exiting");
    expect(menu).toHaveAttribute("inert");
  });
});

/**
 * Which state reaches the accessibility tree per rail button; lint and axe cannot see a missing
 * or wrongly paired attribute, so these tests do.
 */
describe("DocsSidebarBody rail button state semantics", () => {
  const orderTree: VaultManifest["tree"] = {
    name: "root",
    path: "",
    type: "dir",
    children: [
      { name: "architecture", path: "architecture.md", type: "doc", slug: "architecture", title: "Architecture" },
    ],
  };
  const orderDocs = [makeDoc("architecture", "Architecture", new Date().toISOString())];

  it("announces no pressed state for the new doc action", () => {
    renderSidebar([], { canCreateNewDoc: true });
    const button = screen.getByTestId("docs-sidebar-new-doc");
    // An action has no pressed state.
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(button).not.toHaveAttribute("aria-expanded");
  });

  it("announces the pressed state for the filter toggle", () => {
    renderSidebar([]);
    const button = screen.getByTestId("docs-sidebar-search-toggle");
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(screen.getByTestId("docs-sidebar-search-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  it("marks the sort button with expanded and haspopup, not pressed", () => {
    renderSidebar(orderDocs, { tree: orderTree });
    const button = screen.getByTestId("docs-sidebar-order-toggle");
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(screen.getByTestId("docs-sidebar-order-toggle")).toHaveAttribute("aria-expanded", "true");
  });

  /** The visible state and the spoken state are separate facts. */
  it("highlights a non-default sort while reporting the menu closed", () => {
    // No class name is pinned (`.claude/rules/documentation.md`); only that the two facts separate.
    const { unmount } = renderSidebar(orderDocs, { tree: orderTree });
    const atDefault = screen.getByTestId("docs-sidebar-order-toggle");
    const defaultClass = atDefault.className;
    expect(atDefault).toHaveAttribute("aria-expanded", "false");
    unmount();

    renderSidebar(orderDocs, { tree: orderTree, sort: "recent" });
    const atRecent = screen.getByTestId("docs-sidebar-order-toggle");
    expect(atRecent.className).not.toBe(defaultClass);
    // The spoken state follows only the menu.
    expect(atRecent).toHaveAttribute("aria-expanded", "false");
  });
});
