import type { TextSearch } from "@/shared/lib/vault-folder/vault-index/text-search";
import { useState, type ComponentProps } from "react";
import { act, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type {
  RankProjectsReply,
  RankProjectsRequest,
  SearchReply,
  SearchRequest,
} from "@/shared/lib/open-vault/open-vault-protocol";
import enMessages from "../../../../messages/en.json";

/**
 * The answering side stands in for Rust with canned replies: a concept is kept when its title holds
 * the query, in snapshot order, inside the asked kinds and projects; a project when its name does.
 * It answers at once unless `hold` is set, refuses with `failWith`, and records every search.
 */
const answering = vi.hoisted(() => ({
  hold: false,
  failWith: null as string | null,
  searches: [] as Array<{ request: SearchRequest; answer: () => void; refuse: (code: string) => void }>,
  snapshots: new Map<number, readonly { id: string; title: string; kind: string; projectIds: string[] }[]>(),
  projectsBySnapshot: new Map<number, readonly { name: string }[]>(),
  /** The code the project rankings alone are refused with. */
  projectsFailWith: null as string | null,
  projectRankings: 0,
}));

function conceptReply(request: SearchRequest): SearchReply {
  const nodes = answering.snapshots.get(request.stamp.openId) ?? [];
  const query = request.query.trim().toLowerCase();
  const kept = nodes.flatMap((node, position) =>
    request.kinds.includes(node.kind as SearchRequest["kinds"][number]) &&
    (request.projectIds.length === 0 || node.projectIds.some((id) => request.projectIds.includes(id))) &&
    node.title.toLowerCase().includes(query)
      ? [{ position, node }]
      : [],
  );
  const totalByKind: Record<string, number> = {};
  for (const { node } of kept) totalByKind[node.kind] = (totalByKind[node.kind] ?? 0) + 1;
  return {
    stamp: request.stamp,
    rows: kept.slice(0, request.limit).map(({ position, node }) => ({
      node: position,
      score: query ? 6 : 0,
      ...(query ? { matched: { field: "name" as const, text: node.title } } : {}),
    })),
    total: kept.length,
    totalByKind,
    conceptCount: nodes.length,
  };
}

vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  searchOpenVault: (request: SearchRequest) =>
    new Promise<SearchReply>((resolve, reject) => {
      const answer = () => resolve(conceptReply(request));
      const refuse = (code: string) => reject(codedFailure(code));
      answering.searches.push({ request, answer, refuse });
      if (answering.failWith) refuse(answering.failWith);
      else if (!answering.hold) answer();
    }),
  rankOpenVaultProjects: async (request: RankProjectsRequest): Promise<RankProjectsReply> => {
    answering.projectRankings += 1;
    const query = request.query.trim().toLowerCase();
    if (answering.projectsFailWith) throw codedFailure(answering.projectsFailWith);
    const rows = (answering.projectsBySnapshot.get(request.stamp.openId) ?? []).flatMap((card, project) =>
      card.name.toLowerCase().includes(query)
        ? [{ project, score: 7, field: "name" as const, source: "name" as const, text: card.name }]
        : [],
    );
    return { stamp: request.stamp, rows: rows.slice(0, request.limit), total: rows.length };
  },
}));

const { GlobalSearch } = await import("./GlobalSearch");

beforeEach(() => {
  answering.hold = false;
  answering.failWith = null;
  answering.projectsFailWith = null;
  answering.searches.length = 0;
  answering.projectRankings = 0;
});

// One snapshot per node list, as the real revision changes only with the insight.
const revisionStates = new WeakMap<readonly KnowledgeGraphNode[], OpenVaultRevisionState>();
function revisionStateOf(nodes: readonly KnowledgeGraphNode[], projects: readonly Project[] = []): OpenVaultRevisionState {
  const known = revisionStates.get(nodes);
  if (known) return known;
  const openId = answering.snapshots.size + 1;
  answering.snapshots.set(openId, nodes);
  answering.projectsBySnapshot.set(openId, projects);
  const state: OpenVaultRevisionState = { status: "acknowledged", revision: { identity: { openId, revision: 1 }, nodes, documents: [], projects, renew: async () => false } };
  revisionStates.set(nodes, state);
  return state;
}

/** The palette as the app mounts it: Rust holds a snapshot of `nodes` unless a state is given. */
function Search(props: ComponentProps<typeof GlobalSearch>) {
  return <GlobalSearch revisionState={revisionStateOf(props.nodes, props.projects)} folderScope="folder" {...props} />;
}

const searchField = () => screen.getByRole("combobox", { name: COMMAND_LABEL });

/** Waits until the rows drawn answer what is typed. */
async function caughtUp() {
  await waitFor(() => expect(screen.getByTestId("global-search-list")).toHaveAttribute("aria-busy", "false"));
}

async function typeAndSettle(value: string) {
  fireEvent.change(searchField(), { target: { value } });
  await caughtUp();
}

const indexHits = vi.hoisted(() => ({ value: undefined as { path: string; rank: number }[] | undefined, roots: [] as (string | null)[], text: { kind: "answered", index: "ready" } as TextSearch }));
vi.mock("@/shared/lib/vault-folder/vault-index/use-vault-index-hits", () => ({
  useVaultIndexHits: ({ rootPath, query }: { rootPath: string | null; query: string }) => {
    indexHits.roots.push(rootPath);
    return { hits: rootPath && query.trim() ? indexHits.value : undefined, status: null, text: indexHits.text, askAgain: () => {} };
  },
}));

/** The search field's accessible name, read from the catalogue rather than pinned as prose. */
const COMMAND_LABEL = enMessages.searchWidgets.globalSearch.commandLabel;

// cmdk and @tanstack/react-virtual need ResizeObserver, which jsdom lacks.
beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test-only jsdom polyfill
  (globalThis as any).ResizeObserver = ResizeObserverStub;
// Used by cmdk to scroll the active item into view — unimplemented in jsdom.
  window.HTMLElement.prototype.scrollIntoView = () => {};
});

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

const APPROVED_AT = new Date("2026-04-27T00:00:00Z");

function node(input: Partial<KnowledgeGraphNode> & { id: string; title: string }): KnowledgeGraphNode {
  return {
    kind: "capability",
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: APPROVED_AT,
    lastApprovedBy: "test",
    ...input,
  };
}

function project(input: Partial<Project> & { slug: string; name: string }): Project {
  return {
    category: "frontend",
    status: "active",
    description: "",
    tags: [],
    stack: [],
    links: [],
    dependencies: [],
    isHub: false,
    screenshots: [],
    timeline: { start: undefined, end: undefined } as Project["timeline"],
    position: { x: 0, y: 0 } as Project["position"],
    createdAt: new Date(),
    updatedAt: new Date("2026-04-20T00:00:00Z"),
    ...input,
  } as Project;
}

/** cmdk options are marked `data-value="ontology:<id>"`. Match highlighting (<mark>)
 *  splits the title text across several elements and breaks getByText matching, so
 *  options are found by this stable data attribute rather than by RTL text matching. */
function findOntologyOption(nodeId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[cmdk-item][data-value="ontology:${nodeId}"]`,
  );
}

/**
 * Pins the two contracts behind choosing a node without leaving the map: onSelectNode gets the
 * right node, and the kind chips really narrow the results.
 */
describe("GlobalSearch", () => {
  const nodes: KnowledgeGraphNode[] = [
    node({ id: "capability:mcp-server", title: "MCP Server", kind: "capability" }),
    node({ id: "capability:mcp-conflict-guard", title: "MCP Conflict Guard", kind: "capability" }),
    node({ id: "element:mcp-index", title: "mcp/src/index.js", kind: "element" }),
    node({ id: "domain:ai-agent-partner", title: "AI Agent Partner", kind: "domain" }),
  ];
  const projects: Project[] = [project({ slug: "ontology-atlas", name: "ontology-atlas" })];

  it('includes ontology nodes in the results', async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("mcp server");

    expect(findOntologyOption("capability:mcp-server")).not.toBeNull();
  });

  it("lists a matching project once, as its project row, not again as a concept row", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={[...nodes, node({ id: "project:storefront", title: "Online Store", kind: "project" })]}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("online");

    expect(findOntologyOption("project:storefront")).toBeNull();
    expect(document.querySelector('[cmdk-item][data-value="project:storefront"]')).not.toBeNull();
  });

  it("selects the first row of the list a query brings, so Enter at once chooses it", async () => {
    const onSelectNode = vi.fn();
    render(<Search open onOpenChange={() => {}} nodes={nodes} onSelectNode={onSelectNode} />);
    const field = screen.getByRole("combobox", { name: COMMAND_LABEL });

    fireEvent.change(field, { target: { value: "agent" } });

    await waitFor(() =>
      expect(document.querySelector('[cmdk-item][aria-selected="true"]')?.getAttribute("data-value")).toBe(
        "ontology:domain:ai-agent-partner",
      ),
    );
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSelectNode).toHaveBeenCalledWith(expect.objectContaining({ id: "domain:ai-agent-partner" }));
  });

  it('calls onSelectNode with the exact node when a node result is chosen', async () => {
    const onSelectNode = vi.fn();
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={onSelectNode}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("mcp server");
    const option = findOntologyOption("capability:mcp-server");
    expect(option).not.toBeNull();
    fireEvent.click(option!);

    expect(onSelectNode).toHaveBeenCalledTimes(1);
    expect(onSelectNode.mock.calls[0][0]).toMatchObject({ id: "capability:mcp-server" });
  });

  describe("screens and the next step", () => {
    const automations = { id: "automations", destination: "automations" as const, address: DESTINATION_ADDRESS.automations, name: "Automations", words: ["map check"] };
    const nodes = [node({ id: "capability:check", title: "Map check rules" })];

    it("lists a screen after the concepts, which Enter still opens first", async () => {
      const onSelectNode = vi.fn();
      const onOpenScreen = vi.fn();
      render(<Search open onOpenChange={vi.fn()} nodes={nodes} onSelectNode={onSelectNode} screens={[automations]} onOpenScreen={onOpenScreen} />);
      await typeAndSettle("map check");
      expect(screen.getByTestId("global-search-screens")).toHaveTextContent("Automations");
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onSelectNode).toHaveBeenCalledOnce();
      expect(onOpenScreen).not.toHaveBeenCalled();
    });

    it("opens the screen on Enter when only a screen is named so", async () => {
      const onOpenScreen = vi.fn();
      render(<Search open onOpenChange={vi.fn()} nodes={nodes} onSelectNode={vi.fn()} screens={[automations]} onOpenScreen={onOpenScreen} />);
      await typeAndSettle("automations");
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onOpenScreen).toHaveBeenCalledWith(DESTINATION_ADDRESS.automations);
    });

    it("opens the document that matches, not the screen after it, on an Enter pressed before the answers", async () => {
      const onSelectNode = vi.fn();
      const onOpenScreen = vi.fn();
      const written = [node({ id: "capability:nightly", title: "Nightly work", agentSlug: "capabilities/nightly" })];
      const palette = () => (
        <IntlProvider locale="en" messages={enMessages}>
          <Search open onOpenChange={vi.fn()} nodes={written} textSearchRoot="/folder" onSelectNode={onSelectNode} screens={[automations]} onOpenScreen={onOpenScreen} />
        </IntlProvider>
      );
      indexHits.text = { kind: "asking" };
      const { rerender } = rtlRender(palette());
      try {
        await typeAndSettle("automations");
        fireEvent.keyDown(searchField(), { key: "Enter" });
        expect(onOpenScreen).not.toHaveBeenCalled();
        indexHits.value = [{ path: "capabilities/nightly.md", rank: -1 }];
        indexHits.text = { kind: "answered", index: "ready" };
        rerender(palette());
        await waitFor(() => expect(onSelectNode).toHaveBeenCalledOnce());
        expect(onOpenScreen).not.toHaveBeenCalled();
      } finally {
        indexHits.value = undefined;
        indexHits.text = { kind: "answered", index: "ready" };
      }
    });

    it("finds a screen in a folder with no concept, and none while a chip narrows the list", async () => {
      const onOpenScreen = vi.fn();
      const { unmount } = render(<Search open onOpenChange={vi.fn()} nodes={[]} onSelectNode={vi.fn()} screens={[automations]} onOpenScreen={onOpenScreen} />);
      fireEvent.change(searchField(), { target: { value: "automations" } });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onOpenScreen).toHaveBeenCalledWith(DESTINATION_ADDRESS.automations);
      unmount();

      render(<Search open onOpenChange={vi.fn()} nodes={nodes} onSelectNode={vi.fn()} screens={[automations]} onOpenScreen={onOpenScreen} />);
      fireEvent.click(screen.getByRole("button", { name: "Capability" }));
      await typeAndSettle("automations");
      expect(screen.queryByTestId("global-search-screens")).toBeNull();
    });

    it("offers to ask the agent about a name nothing matches, and only then", async () => {
      const onAskAgent = vi.fn();
      const onOpenChange = vi.fn();
      const palette = (open: boolean) => (
        <IntlProvider locale="en" messages={enMessages}>
          <Search open={open} onOpenChange={onOpenChange} nodes={nodes} onSelectNode={vi.fn()} onAskAgent={onAskAgent} />
        </IntlProvider>
      );
      const { rerender } = rtlRender(palette(true));
      await typeAndSettle("map check");
      expect(screen.queryByTestId("global-search-ask-agent")).toBeNull();
      await typeAndSettle("zzqq");
      fireEvent.click(screen.getByTestId("global-search-ask-agent"));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onAskAgent).not.toHaveBeenCalled();
      rerender(palette(false));
      await waitFor(() => expect(onAskAgent).toHaveBeenCalledExactlyOnceWith("zzqq"));
    });
  });

  it('narrows results with a kind filter chip', async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("mcp");
    // Without a filter, all 2 capabilities and 1 element are visible.
    expect(findOntologyOption("capability:mcp-server")).not.toBeNull();
    expect(findOntologyOption("capability:mcp-conflict-guard")).not.toBeNull();
    expect(findOntologyOption("element:mcp-index")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Component" }));
    await caughtUp();

    // After activating the ELEMENT chip, the capability results disappear and only the element remains.
    expect(findOntologyOption("capability:mcp-server")).toBeNull();
    expect(findOntologyOption("capability:mcp-conflict-guard")).toBeNull();
    expect(findOntologyOption("element:mcp-index")).not.toBeNull();
  });

  // cmdk's root turns Enter anywhere into "open the highlighted row" with preventDefault, which
  // swallowed Enter on a focused chip or close button.
  describe('Enter belongs to the focused control', () => {
    const openPalette = (onSelectNode = vi.fn()) => {
      render(
        <Search
          open
          onOpenChange={() => {}}
          nodes={nodes}
          onSelectNode={onSelectNode}
          projects={projects}
          onSelectProject={() => {}}
        />,
      );
      return onSelectNode;
    };

    it('does not open a result on Enter over a filter chip', async () => {
      const onSelectNode = openPalette();
      await typeAndSettle("mcp");
      const chip = screen.getByRole("button", { name: "Component" });
      chip.focus();
      fireEvent.keyDown(chip, { key: "Enter" });
      expect(onSelectNode).not.toHaveBeenCalled();
    });

    it('does not open a result on Enter over the close button', async () => {
      const onSelectNode = openPalette();
      await typeAndSettle("mcp");
      const close = screen.getByTestId("global-search-close");
      close.focus();
      fireEvent.keyDown(close, { key: "Enter" });
      expect(onSelectNode).not.toHaveBeenCalled();
    });

    it('opens the result on Enter in the search input', async () => {
      // From the search field, Enter still opens the highlighted row.
      const onSelectNode = openPalette();
      await typeAndSettle("mcp server");
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onSelectNode).toHaveBeenCalledTimes(1);
    });
  });

  it('demotes a file-path-shaped element title to mono quaternary and keeps ordinary titles primary', async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("mcp");

    const pathLikeRow = findOntologyOption("element:mcp-index");
    expect(pathLikeRow?.querySelector('[data-search-result-path-like="true"]')).not.toBeNull();

    const plainRow = findOntologyOption("capability:mcp-server");
    expect(plainRow?.querySelector('[data-search-result-path-like="true"]')).toBeNull();
  });

  /**
   * GlobalSearch is controlled, so Escape and trigger focus return are pinned here rather than
   * trusted to Radix.
   */
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open trigger
        </button>
        <Search
          open={open}
          onOpenChange={setOpen}
          nodes={nodes}
          onSelectNode={() => {}}
          projects={projects}
          onSelectProject={() => {}}
        />
      </>
    );
  }

  it('closes on Escape through onOpenChange(false)', () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  /**
   * The first Escape closes and clears. The app's global Escape handlers look
   * for `[role="dialog"][aria-modal="true"]`, which Radix does not set.
   */
  it('declares itself modal with aria-modal while open', () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    expect(
      document.querySelector('[role="dialog"][aria-modal="true"]'),
    ).not.toBeNull();
  });

  it('closes and clears the input on the first Escape even with a global capture handler that yields to modals', () => {
    // Imitates the first-run card's window-capture handler that yields while a modal is open.
    const guardFired = vi.fn();
    const guard = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return;
      event.preventDefault();
      guardFired();
    };
    window.addEventListener("keydown", guard, { capture: true });

    try {
      render(<Harness />);
      const trigger = screen.getByRole("button", { name: "open trigger" });
      trigger.focus();
      fireEvent.click(trigger);

      const input = screen.getByRole("combobox");
      fireEvent.change(input, { target: { value: "core" } });
      expect((input as HTMLInputElement).value).toBe("core");

      fireEvent.keyDown(document, { key: "Escape" });

      expect(guardFired).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      // Reopening does not carry the previous input.
      fireEvent.click(screen.getByRole("button", { name: "open trigger" }));
      expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("");
    } finally {
      window.removeEventListener("keydown", guard, { capture: true });
    }
  });

  it('returns focus to the trigger when closed', async () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('marks the scrim and panel with data-overlay-spring', () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={projects}
        onSelectProject={() => {}}
      />,
    );

    expect(
      document.querySelectorAll('[data-overlay-spring="true"]').length,
    ).toBeGreaterThanOrEqual(2);
  });
});

// A scrim click closes. Dialog.Content is itself a full-screen wrapper, so Radix sees no outside to
// click.
describe('GlobalSearch scrim click closes', () => {
  const nodes: KnowledgeGraphNode[] = [
    node({ id: "capability:mcp-server", title: "MCP Server", kind: "capability" }),
  ];

  function renderPalette(onOpenChange: (open: boolean) => void) {
    render(
      <Search
        open
        onOpenChange={onOpenChange}
        nodes={nodes}
        onSelectNode={() => {}}
      />,
    );
  }

  it('closes when the wrapper scrim is clicked', () => {
    const onOpenChange = vi.fn();
    renderPalette(onOpenChange);

    fireEvent.pointerDown(screen.getByRole("dialog"));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('stays open when the panel interior is clicked', () => {
    const onOpenChange = vi.fn();
    renderPalette(onOpenChange);

    fireEvent.pointerDown(screen.getByRole("combobox", { name: COMMAND_LABEL }));

    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

/** The footer names the searched scope beside the count in every state. */
describe("GlobalSearch — footer names the searched scope", () => {
  const nodes: KnowledgeGraphNode[] = [
    node({ id: "capability:mcp-server", title: "MCP Server", kind: "capability" }),
    node({ id: "capability:checkout", title: "Checkout", kind: "capability" }),
  ];

  function footerText(): string {
    // Three spans with a CSS gap, joined the way the eye reads them.
    return Array.from(screen.getByTestId("global-search-footer-count").children)
      .map((child) => child.textContent?.trim() ?? "")
      .join(" ");
  }

  it("names the single loaded project beside the indexed count", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );

    await caughtUp();
    expect(footerText()).toMatch(/^3 .+ · Online Store$/);
  });

  it("never breaks the number and lets only the scope name truncate", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );
    await caughtUp();
    // Only the scope name yields in a narrow footer; the count and hints keep their width.
    const count = screen.getByTestId("global-search-footer-count");
    expect(count.className).toContain("min-w-0");
    expect(count.children[0]?.className).toContain("shrink-0");
    const scope = screen.getByTestId("global-search-footer-scope");
    expect(scope.className).toContain("truncate");
    expect(scope.className).toContain("min-w-0");
    expect(count.nextElementSibling?.className).toContain("shrink-0");
  });

  it("reads the scope name in the reader's locale, like the map label does", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={[
          ...nodes,
          node({
            id: "project:storefront",
            title: "Online Store",
            kind: "project",
            displayLocales: { en: "Online Store (EN)" },
          }),
        ]}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );
    await caughtUp();
    expect(footerText()).toMatch(/^3 .+ · Online Store \(EN\)$/);
  });

  it("counts only what the map draws, so a starter README is not an indexed concept", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={[...nodes, node({ id: "vault-readme:README", title: "My ontology vault", kind: "vault-readme" })]}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );
    await caughtUp();
    expect(footerText()).toMatch(/^3 .+ · Online Store$/);
  });

  it("keeps the name beside the match count once a query narrows the list", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("mcp server");

    expect(footerText()).toBe("1 match · Online Store");
  });

  /* A project card and its `kind:project` node are one thing and count once in matches. */
  it("counts a project that also matched as a node once", async () => {
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={[
          ...nodes,
          node({ id: "project:storefront", title: "Online Store", kind: "project" }),
        ]}
        onSelectNode={() => {}}
        projects={[project({ slug: "storefront", name: "Online Store" })]}
        onSelectProject={() => {}}
      />,
    );

    await typeAndSettle("Online Store");

    expect(footerText()).toBe("1 match · Online Store");
  });

  it("falls back to the folder, or on the map to the map, when no single project names the scope", async () => {
    const twoProjects = [
      project({ slug: "storefront", name: "Online Store" }),
      project({ slug: "atlas", name: "Ontology Atlas" }),
    ];
    const copy = enMessages.searchWidgets.globalSearch;
    const { unmount } = render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={twoProjects}
        onSelectProject={() => {}}
      />,
    );
    await caughtUp();
    expect(footerText()).toBe(`4 ${copy.indexed.replace("{count}", "").trim()} · ${copy.scopeFallback}`);
    unmount();

    render(
      <Search
        open
        onMap
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        projects={twoProjects}
        onSelectProject={() => {}}
      />,
    );
    await caughtUp();
    expect(footerText()).toBe(`4 ${copy.indexed.replace("{count}", "").trim()} · ${copy.onMap.scopeFallback}`);
  });
});

/**
 * Map wording renders only on the map: each `onMap` string is swapped for a marker, and the test
 * drives every state that shows them, both on and off the map.
 */
describe("GlobalSearch — says \"map\" only on the map", () => {
  const MARK = "MAP-ONLY:";
  const mapOnlyKeys = Object.keys(enMessages.searchWidgets.globalSearch.onMap);

  function marked() {
    const messages = structuredClone(enMessages);
    const onMap: Record<string, string> = messages.searchWidgets.globalSearch.onMap;
    for (const key of mapOnlyKeys) onMap[key] = `${MARK}${key}`;
    return messages;
  }

  /** Every state that shows a placed string: the dialog chrome, a miss, and an empty folder. */
  async function renderEveryState(onMap: boolean): Promise<string> {
    const messages = marked();
    const nodes = [node({ id: "capability:checkout", title: "Checkout" })];
    const twoProjects = [
      project({ slug: "storefront", name: "Online Store" }),
      project({ slug: "atlas", name: "Ontology Atlas" }),
    ];
    const seen: string[] = [];
    const miss = rtlRender(
      <IntlProvider locale="en" messages={messages}>
        <Search
          open
          onMap={onMap}
          onOpenChange={() => {}}
          nodes={nodes}
          onSelectNode={() => {}}
          projects={twoProjects}
          onSelectProject={() => {}}
        />
      </IntlProvider>,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "no-such-thing" } });
    await caughtUp();
    seen.push(document.body.innerHTML);
    miss.unmount();

    const empty = rtlRender(
      <IntlProvider locale="en" messages={messages}>
        <Search open onMap={onMap} onOpenChange={() => {}} nodes={[]} onSelectNode={() => {}} projects={[]} onSelectProject={() => {}} />
      </IntlProvider>,
    );
    seen.push(document.body.innerHTML);
    empty.unmount();
    return seen.join("\n");
  }

  it("renders no map-only string when it opens off the map", async () => {
    const html = await renderEveryState(false);
    expect(html).not.toContain(MARK);
  });

  it("renders every map-only string on the map, so the check above can fail", async () => {
    const html = await renderEveryState(true);
    for (const key of mapOnlyKeys) expect(html, key).toContain(`${MARK}${key}`);
  });
});

/**
 * Focus leaves when the dialog closes, not after its exit motion. The content is given the
 * browser's animation names so Radix keeps it mounted until `animationend`, as on screen.
 */
describe("GlobalSearch — focus leaves with the dialog", () => {
  const nodes = [node({ id: "capability:checkout", title: "Checkout" })];

  beforeEach(() => {
    const original = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      const style = original(element, pseudo);
      if (!(element instanceof HTMLElement) || element.getAttribute("role") !== "dialog") return style;
      return new Proxy(style, {
        get(target, property) {
          if (property === "animationName") {
            return element.getAttribute("data-state") === "closed" ? "overlaySpringOut" : "overlaySpringIn";
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function Opener() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open trigger
        </button>
        <button type="button">another sheet</button>
        <Search open={open} onOpenChange={setOpen} nodes={nodes} onSelectNode={() => {}} />
      </>
    );
  }

  function openFromTrigger() {
    render(<Opener />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
    return trigger;
  }

  function finishExit(content: Element) {
    const end = new Event("animationend", { bubbles: true });
    Object.defineProperty(end, "animationName", { value: "overlaySpringOut" });
    act(() => {
      content.dispatchEvent(end);
    });
  }

  it("lets go of focus as soon as it closes, while its exit still plays", () => {
    openFromTrigger();
    fireEvent.keyDown(document, { key: "Escape" });
    const content = document.querySelector('[role="dialog"]');
    expect(content, "the exit should still be playing").toHaveAttribute("data-state", "closed");
    expect(content?.contains(document.activeElement), "focus stayed in the closed field").toBe(false);
  });

  it("still returns focus to the opener once the exit ends, when nothing else took it", async () => {
    const trigger = openFromTrigger();
    fireEvent.keyDown(document, { key: "Escape" });
    finishExit(document.querySelector('[role="dialog"]')!);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("leaves focus with a surface that took it during the exit", async () => {
    openFromTrigger();
    fireEvent.keyDown(document, { key: "Escape" });
    const sheet = screen.getByRole("button", { name: "another sheet", hidden: true });
    sheet.focus();
    finishExit(document.querySelector('[role="dialog"]')!);
    // `onCloseAutoFocus` decides synchronously on unmount, so no extra wait is needed.
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(document.activeElement, "the closing search pulled focus back to its opener").toBe(sheet);
  });
});

describe("GlobalSearch over document text", () => {
  afterEach(() => {
    indexHits.value = undefined;
    indexHits.roots = [];
    indexHits.text = { kind: "answered", index: "ready" };
  });

  const undoNodes = [
    node({ id: "capability:review", title: "Meaning write review", agentSlug: "capabilities/review" }),
    node({ id: "capability:undo", title: "Undo store", agentSlug: "capabilities/undo" }),
    node({ id: "element:ref", title: "Referenced only", kind: "element", agentSlug: "elements/ref", hasOwnDocument: false }),
  ];

  it("lists a concept whose document holds the words, once, after the ones matched by name", async () => {
    indexHits.value = ["capabilities/undo.md", "elements/ref.md", "README.md", "capabilities/review.md"].map((path, rank) => ({ path, rank }));
    const onSelectNode = vi.fn();
    render(<Search open onOpenChange={() => {}} nodes={undoNodes} onSelectNode={onSelectNode} textSearchRoot="/vault" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "undo" } });
    await caughtUp();

    expect(screen.getAllByRole("option").map((row) => row.textContent)).toEqual([
      expect.stringContaining("Undo store"),
      expect.stringContaining("Meaning write review"),
    ]);
    expect(screen.getByTestId("global-search-text-group")).toHaveTextContent("Meaning write review");
    expect(screen.getByTestId("global-search-footer-count")).toHaveTextContent("2");
  });

  it("opens a text match with Enter when nothing matches by name", async () => {
    indexHits.value = [{ path: "capabilities/review.md", rank: 0 }];
    const onSelectNode = vi.fn();
    render(<Search open onOpenChange={() => {}} nodes={undoNodes} onSelectNode={onSelectNode} textSearchRoot="/vault" />);
    const field = screen.getByRole("combobox");
    fireEvent.change(field, { target: { value: "approval card" } });
    await caughtUp();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSelectNode).toHaveBeenCalledWith(undoNodes[0]);
  });

  it("says nothing matches only once the documents have been searched", async () => {
    indexHits.text = { kind: "asking" };
    render(<Search open onOpenChange={() => {}} nodes={undoNodes} onSelectNode={() => {}} textSearchRoot="/vault" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "approval" } });
    await caughtUp();
    expect(screen.queryByText(/approval/)).toBeNull();

    indexHits.text = { kind: "answered", index: "ready" };
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "approval card" } });
    await caughtUp();
    expect(screen.getAllByText(/approval card/).length).toBeGreaterThan(0);
  });

  it.each([
    ["refused", { kind: "refused" }],
    ["off", { kind: "answered", index: "off" }],
    ["building", { kind: "answered", index: "absent" }],
  ] as const)("says the documents were not all searched when the index is %s", async (words, text) => {
    indexHits.text = text;
    render(<Search open onOpenChange={() => {}} nodes={undoNodes} onSelectNode={() => {}} textSearchRoot="/vault" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "approval card" } });
    await caughtUp();
    expect(screen.getByTestId("global-search-status")).toHaveTextContent(enMessages.searchWidgets.reach[words]);
  });

  it("keeps the last finished answer on screen while a longer query settles, instead of blinking", async () => {
    render(<Search open onOpenChange={() => {}} nodes={undoNodes} onSelectNode={() => {}} textSearchRoot="/vault" />);
    const field = screen.getByRole("combobox");
    fireEvent.change(field, { target: { value: "zebra" } });
    await caughtUp();
    expect(screen.getAllByText(/zebra/).length).toBeGreaterThan(0);

    indexHits.text = { kind: "asking" };
    fireEvent.change(field, { target: { value: "zebra cr" } });
    await caughtUp();
    expect(screen.getAllByText(/"zebra"/).length).toBeGreaterThan(0);

    // A match ends it: the old sentence does not come back under the next unfinished query.
    fireEvent.change(field, { target: { value: "undo" } });
    await caughtUp();
    fireEvent.change(field, { target: { value: "undo zebra" } });
    await caughtUp();
    expect(screen.queryByText(/zebra/)).toBeNull();
  });

  it("asks the index nothing while the palette is closed", () => {
    render(<Search open={false} onOpenChange={() => {}} nodes={undoNodes} onSelectNode={() => {}} textSearchRoot="/vault" />);
    expect(indexHits.roots.every((root) => root === null)).toBe(true);
  });
});

/**
 * Everything drawn belongs to the last answer: while a newer input is out the rows stay, the wait
 * is named after 400 ms, Enter is remembered, a failure is held with a way to ask again, and a
 * folder change drops what was held.
 */
describe("GlobalSearch while Rust answers", () => {
  const copy = enMessages.searchWidgets.globalSearch;
  const nodes: KnowledgeGraphNode[] = [
    node({ id: "capability:mcp-server", title: "MCP Server" }),
    node({ id: "capability:mcp-guard", title: "MCP Guard" }),
    node({ id: "capability:checkout", title: "Checkout" }),
  ];
  const list = () => screen.getByTestId("global-search-list");
  const options = () => screen.queryAllByRole("option").map((row) => row.getAttribute("data-value"));
  const status = () => screen.getByTestId("global-search-status");
  const lastSearch = () => answering.searches.at(-1)!;

  function renderPalette(onSelectNode = vi.fn()) {
    render(<Search open onOpenChange={() => {}} nodes={nodes} onSelectNode={onSelectNode} />);
    return onSelectNode;
  }

  it("keeps the answered rows, marks and count while a newer query is out", async () => {
    renderPalette();
    await typeAndSettle("mcp");
    answering.hold = true;
    fireEvent.change(searchField(), { target: { value: "mcp s" } });

    expect(list()).toHaveAttribute("data-answered-query", "mcp");
    expect(list()).toHaveAttribute("aria-busy", "true");
    expect(options()).toEqual(["ontology:capability:mcp-server", "ontology:capability:mcp-guard"]);
    expect([...document.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["MCP", "MCP"]);
    expect(screen.getByTestId("global-search-footer-count")).toHaveTextContent("2 matches");
    expect(screen.queryByText(/searchable/)).toBeNull();
    expect(screen.queryByText(/No concept in/)).toBeNull();

    await act(async () => lastSearch().answer());
    expect(list()).toHaveAttribute("data-answered-query", "mcp s");
    expect(options()).toEqual(["ontology:capability:mcp-server"]);
  });

  it("never draws an older reply that arrives after a newer query was asked", async () => {
    renderPalette();
    await caughtUp();
    answering.hold = true;
    fireEvent.change(searchField(), { target: { value: "mc" } });
    fireEvent.change(searchField(), { target: { value: "check" } });
    const [older, newer] = answering.searches.slice(-2);
    await act(async () => newer?.answer());
    await act(async () => older?.answer());
    expect(list()).toHaveAttribute("data-answered-query", "check");
    expect(options()).toEqual(["ontology:capability:checkout"]);
  });

  it("names the wait in the count's place at 400 ms from falling behind, unmoved by a later key", async () => {
    vi.useFakeTimers();
    try {
      renderPalette();
      await act(async () => {});
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "mcp" } });
      act(() => vi.advanceTimersByTime(300));
      fireEvent.change(searchField(), { target: { value: "mcp s" } });
      act(() => vi.advanceTimersByTime(99));
      expect(screen.queryByTestId("global-search-pending")).toBeNull();
      expect(status()).toHaveTextContent(/^$/);
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId("global-search-pending")).toHaveTextContent(copy.searching);
      expect(screen.getByTestId("global-search-footer-count")).toContainElement(screen.getByTestId("global-search-pending"));
      expect(status()).toHaveTextContent(copy.searching);
      await act(async () => lastSearch().answer());
      expect(screen.queryByTestId("global-search-pending")).toBeNull();
      expect(status()).toHaveTextContent("1 match");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Enter pressed before the answer", () => {
    it("opens the first row of the answer once it arrives, and nothing before", async () => {
      const onSelectNode = renderPalette();
      await caughtUp();
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "check" } });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onSelectNode).not.toHaveBeenCalled();
      await act(async () => lastSearch().answer());
      expect(onSelectNode).toHaveBeenCalledTimes(1);
      expect(onSelectNode).toHaveBeenCalledWith(expect.objectContaining({ id: "capability:checkout" }));
    });

    it("is forgotten on the next key", async () => {
      const onSelectNode = renderPalette();
      await caughtUp();
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "check" } });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      fireEvent.keyDown(searchField(), { key: "o" });
      await act(async () => lastSearch().answer());
      expect(onSelectNode).not.toHaveBeenCalled();
    });

    it("opens a held row picked by arrow at once", async () => {
      const onSelectNode = renderPalette();
      await typeAndSettle("mcp");
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "mcp s" } });
      fireEvent.keyDown(searchField(), { key: "ArrowDown" });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      expect(onSelectNode).toHaveBeenCalledWith(expect.objectContaining({ id: "capability:mcp-guard" }));
    });

    it("ignores an Enter that ends an IME composition", async () => {
      const onSelectNode = renderPalette();
      await caughtUp();
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "check" } });
      fireEvent.keyDown(searchField(), { key: "Enter", isComposing: true });
      await act(async () => lastSearch().answer());
      expect(onSelectNode).not.toHaveBeenCalled();
    });

    it("opens nothing when the answer is a failure or has no rows", async () => {
      const onSelectNode = renderPalette();
      await caughtUp();
      answering.hold = true;
      fireEvent.change(searchField(), { target: { value: "check" } });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      await act(async () => lastSearch().refuse("search-failed"));
      fireEvent.change(searchField(), { target: { value: "nothing here" } });
      fireEvent.keyDown(searchField(), { key: "Enter" });
      await act(async () => lastSearch().answer());
      answering.hold = false;
      await typeAndSettle("check");
      expect(onSelectNode).not.toHaveBeenCalled();
    });
  });

  it("keeps the concept rows when only the projects fail, says so, and asks both again", async () => {
    answering.projectsFailWith = "search-failed";
    const copy = enMessages.searchWidgets.globalSearch;
    const sentence = copy.projectsFailed;
    const storefront = [project({ slug: "storefront", name: "Online Store" })];
    const concepts = [node({ id: "capability:store", title: "Store orders", kind: "capability" })];
    render(<Search open onOpenChange={() => {}} nodes={concepts} onSelectNode={() => {}} projects={storefront} onSelectProject={() => {}} />);

    await typeAndSettle("store");
    expect(findOntologyOption("capability:store")).not.toBeNull();
    expect(screen.queryByTestId("global-search-failed")).toBeNull();
    expect(screen.getByTestId("global-search-projects-failed")).toHaveTextContent(sentence);
    expect(screen.getByTestId("global-search-status")).toHaveTextContent(sentence);

    // With no concept row either, the list never claims that nothing matches.
    await typeAndSettle("online");
    expect(screen.getByTestId("global-search-projects-failed")).toBeInTheDocument();
    expect(screen.queryByText(/No matches/)).toBeNull();

    answering.projectsFailWith = null;
    fireEvent.click(screen.getByTestId("global-search-again"));
    await waitFor(() => expect(document.querySelector('[cmdk-item][data-value="project:storefront"]')).not.toBeNull());
    expect(screen.queryByTestId("global-search-projects-failed")).toBeNull();
  });

  it("says a failure in words until the next answer, keeps document rows, and asks once per input", async () => {
    indexHits.value = [{ path: "capabilities/checkout.md", rank: 0 }];
    const withDocument = [node({ id: "capability:checkout", title: "Checkout", agentSlug: "capabilities/checkout" })];
    render(<Search open onOpenChange={() => {}} nodes={withDocument} onSelectNode={() => {}} textSearchRoot="/vault" />);
    await caughtUp();
    const before = answering.searches.length;
    answering.failWith = "search-failed";
    fireEvent.change(searchField(), { target: { value: "pay" } });

    const failed = await screen.findByTestId("global-search-failed");
    expect(failed).toHaveAttribute("data-code", "search-failed");
    expect(failed).toHaveTextContent(copy.searchFailed);
    expect(failed).not.toHaveTextContent("search-failed");
    expect(answering.searches.length).toBe(before + 1);
    expect(screen.getByTestId("global-search-text-group")).toHaveTextContent("Checkout");
    expect(document.querySelector('[cmdk-group]:not([data-testid="global-search-text-group"]) [cmdk-item]')).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(status()).toHaveTextContent(copy.searchFailed);

    answering.failWith = null;
    answering.hold = true;
    fireEvent.change(searchField(), { target: { value: "check" } });
    expect(answering.searches.length).toBe(before + 2);
    expect(screen.getByTestId("global-search-failed")).toBeInTheDocument();
    await act(async () => lastSearch().answer());
    expect(screen.queryByTestId("global-search-failed")).toBeNull();
    expect(options()).toContain("ontology:capability:checkout");
    indexHits.value = undefined;
  });

  it("sends a refused snapshot again on Search again and puts focus back in the field", async () => {
    const resendSnapshot = vi.fn();
    render(
      <Search
        open
        onOpenChange={() => {}}
        nodes={nodes}
        onSelectNode={() => {}}
        revisionState={{ status: "refused", code: "snapshot-refused", resendSnapshot }}
      />,
    );
    expect(screen.getByTestId("global-search-failed")).toHaveAttribute("data-code", "snapshot-refused");
    expect(screen.getByTestId("global-search-failed")).not.toHaveTextContent("snapshot-refused");
    expect(answering.searches).toHaveLength(0);
    const again = screen.getByTestId("global-search-again");
    again.focus();
    fireEvent.click(again);
    expect(resendSnapshot).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(searchField());
  });

  it("drops the rows of the folder before in the commit the folder changes", async () => {
    const otherNodes = [node({ id: "capability:mcp-ledger", title: "MCP Ledger" })];
    const view = render(<Search open onOpenChange={() => {}} nodes={nodes} onSelectNode={() => {}} folderScope="a" />);
    await typeAndSettle("mcp");
    answering.hold = true;
    view.rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <Search open onOpenChange={() => {}} nodes={otherNodes} onSelectNode={() => {}} folderScope="b" />
      </IntlProvider>,
    );
    expect(options()).toEqual([]);
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    expect(screen.queryByText(/No concept in/)).toBeNull();
    expect(screen.getByTestId("global-search-footer-count")).not.toHaveTextContent(/match/);
    await act(async () => lastSearch().answer());
    expect(options()).toEqual(["ontology:capability:mcp-ledger"]);
  });

  it("speaks in one status region, saying nothing while behind under 400 ms", async () => {
    renderPalette();
    await typeAndSettle("mcp");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(status()).toHaveTextContent("2 matches");
    answering.hold = true;
    fireEvent.change(searchField(), { target: { value: "zzz" } });
    expect(status()).toHaveTextContent(/^$/);
    await act(async () => lastSearch().answer());
    expect(status()).toHaveTextContent('No concept in this folder matches "zzz".');
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });
});
