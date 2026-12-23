import {
  act,
  fireEvent,
  render,
  screen,
  waitForElementToBeRemoved,
} from "@testing-library/react";
import type React from "react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { treeFixture } from "@/tests/helpers/ontology-tree-fixture";
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { waitFor } from "@/tests/helpers/wait-for";
import { conceptAnswers } from "../model/concept-answers.fixture";

// No router or IntlProvider mounts here; the link is an anchor whose href names the address it
// opens. The rows read the screen's language through `shared/lib/locale-text/latin-eyebrow`.
vi.mock("use-intl", () => ({
  useLocale: () => "ko",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

// The first-run module needs vault and i18n providers and is tested in
// `FirstRunStarterModule.test.tsx`; stubbed to a spy that renders children, so this file checks
// INDEX alone and the props it passes.
const firstRunStarterProps = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/features/first-run-starter", () => ({
  FirstRunStarterModule: (props: { children?: React.ReactNode }) => {
    firstRunStarterProps.current = props;
    return <>{props.children}</>;
  },
}));

// Rust answers which concepts a search keeps; the fixture stands in for it (`concept-answers.fixture.ts`).
vi.mock("@/features/vault-ontology", async () => {
  const { revisionStateFake } = await import("../model/concept-answers.fixture");
  return { useOntologyInsight: () => ({ insight: null }), useOpenVaultRevisionState: revisionStateFake };
});
vi.mock("@/entities/vault-session", async () => {
  const { conceptAnswers: answers } = await import("../model/concept-answers.fixture");
  return { useVaultSessionIdentityScope: () => answers.folder };
});
vi.mock("@/shared/lib/open-vault/tauri-open-vault", async (importOriginal) => {
  const { filterConceptNamesFake } = await import("../model/concept-answers.fixture");
  return {
    ...(await importOriginal<typeof import("@/shared/lib/open-vault/tauri-open-vault")>()),
    filterOpenVaultNames: filterConceptNamesFake,
  };
});

// The block import module is stubbed for the same reason (`BlockImportModule.test.tsx`).
const blockImportMounted = vi.hoisted(() => ({ current: 0 }));
vi.mock("@/features/ontology-blocks", () => ({
  BlockImportModule: () => {
    blockImportMounted.current += 1;
    return null;
  },
}));

function makeNode(id: string, kind: string, title?: string): KnowledgeGraphNode {
  return {
    id,
    title: title ?? id,
    kind,
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: new Date("2026-04-27"),
    lastApprovedBy: "system",
  };
}

function makeEdge(id: string, from: string, to: string): KnowledgeGraphEdge {
  return {
    id,
    from,
    to,
    type: "contains",
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: new Date("2026-04-27"),
    lastApprovedBy: "system",
  };
}

const labels = {
  label: "Index",
  fold: "Collapse",
  foldAria: "Collapse INDEX",
  searchPlaceholder: "Search concepts",
  searchMatches: "Matching concepts",
  censusConcepts: "concepts",
  sourceDocumentsReading: "reading 3 of 9",
  holdsSelection: "The selected concept is inside",
  censusRelations: "relations",
  censusDomains: "domains",
  capabilitiesShort: "caps",
  elementsShort: "elems",
  subcountsTitle: "caps: one thing a person can do · elems: the code that implements it",
  domainCountTitle: "겹침 포함", freshTitle: "recently updated",
  emptyHint: "No matches",
  segmentAll: "All",
  segmentRecent: "Recent changes 0",
  segmentRecentAria: "Filter by recent changes",
  recentEmptyHint: "Nothing changed in the last 7 days",
  agentBadge: "Agent just now",
  brokenDocsLabel: "2 docs the checks caught",
  brokenDocsAction: "Show",
  brokenDocsHide: "Hide",
  openedInsideLabel: 'opened-inside',
  openedInsideDismiss: 'opened-inside-dismiss',
  tidyHeading: "To tidy",
};

const BROKEN = [{ slug: "capabilities/pay", title: "Pay" }, { slug: "domains/untitled" }];

const FIXTURE_NODES = [
  makeNode("project:root", "project", "ontology-atlas"),
  makeNode("domain:onboarding", "domain", "Onboarding & UX"),
  makeNode("capability:mcp-server", "capability", "MCP Server"),
  makeNode("capability:cli-entry", "capability", "CLI Developer Entry"),
  makeNode("element:agent-brief", "element", "Agent Brief"),
];

const { TopologyIndexPanel } = await import("./TopologyIndexPanel");

beforeEach(() => {
  conceptAnswers.reset(FIXTURE_NODES);
});

/** The search slot's one live region, which carries the count, the wait or the failure. */
const searchStatus = () => screen.getByTestId("index-filter-status");

function buildFixtureTree() {
  const nodes = FIXTURE_NODES;
  const edges = [
    makeEdge("e1", "project:root", "domain:onboarding"),
    makeEdge("e2", "domain:onboarding", "capability:mcp-server"),
    makeEdge("e3", "domain:onboarding", "capability:cli-entry"),
    makeEdge("e4", "capability:mcp-server", "element:agent-brief"),
  ];
  return treeFixture(nodes, edges);
}

describe("TopologyIndexPanel", () => {
  /*
   * One badge column, one meaning: the row's number is the map node's mark, counted from the same
   * domain census for every kind (`views/home/lib/map-canvas/map-adapter.ts`).
   */
  it("a project row counts the concepts inside it by the rule a domain's row follows, alone or among others", () => {
    const census = new Map([
      ["project:root", { id: "project:root", title: "ontology-atlas", domainCount: 1, capabilityCount: 2, elementCount: 1, total: 4 }],
      ["domain:onboarding", { id: "domain:onboarding", title: "Onboarding & UX", domainCount: 0, capabilityCount: 2, elementCount: 1, total: 3 }],
    ]);
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={7}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={{ ...labels, subtotalTitle: "하위 전체" }}
        domainCensus={census}
      />,
    );

    const projectRow = document.querySelector('[data-index-row="project:root"]')!;
    const badge = projectRow.querySelector('[data-testid="topology-index-row-count"]')!;
    expect(badge.textContent?.trim(), 'the whole map is 7: the rest is not in this project').toBe("4");
    expect(badge.getAttribute("title")).toBe("하위 전체 4");
    const domainBadge = document.querySelector('[data-index-row="domain:onboarding"] [data-testid="topology-index-row-count"]')!;
    expect(domainBadge.getAttribute("title")).toContain("하위 전체 3");
  });

  it("counts a row the census has no line for down every step, by the same rule", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const projectRow = document.querySelector('[data-index-row="project:root"]')!;
    expect(projectRow.querySelector('[data-testid="topology-index-row-count"]')?.textContent?.trim()).toBe("4");
  });

  it("uses one tree role without conflicting navigation semantics", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const tree = screen.getByRole("tree", { name: labels.label });
    expect(tree.tagName).toBe("DIV");
  });

  /* The rail names the open folder; the panel names it only while files are still arriving. */
  describe("the folder line while files are read", () => {
    const base = {
      treeResult: buildFixtureTree(),
      totalConcepts: 4,
      totalRelations: 3,
      domainCount: 1,
      changedSlugs: new Set<string>(),
      selectedId: null,
      onSelect: () => {},
      onCollapse: () => {},
      labels,
    };

    it("names the folder and the reading count while files are still arriving", () => {
      render(<TopologyIndexPanel {...base} sourceName="my-vault" sourceLoadProgress={{ read: 3, total: 9 }} />);

      const line = screen.getByTestId("topology-index-source");
      expect(line).toHaveTextContent("my-vault");
      expect(line).toHaveTextContent("reading 3 of 9");
      expect(line.querySelector("[data-vault-load-progress]")).toHaveAttribute("data-vault-load-progress", "3/9");
    });

    it("leaves once the read ends, and stays away with no folder open", () => {
      const { rerender } = render(<TopologyIndexPanel {...base} sourceName="my-vault" sourceLoadProgress={null} />);
      expect(screen.queryByTestId("topology-index-source")).not.toBeInTheDocument();

      rerender(<TopologyIndexPanel {...base} />);
      expect(screen.queryByTestId("topology-index-source")).not.toBeInTheDocument();
    });
  });

  // The filter says which rows survived; the mark says where the query landed.
  it('marks where the typed text sits in the remaining rows', async () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const search = screen.getByTestId("topology-index-search");
    fireEvent.change(search, { target: { value: "MCP" } });

    const row = await screen.findByText(
      (_, element) => element?.textContent === "MCP Server" && element.tagName === "SPAN",
    );
    const mark = row.querySelector("mark");
    expect(mark).not.toBeNull();
    expect(mark?.textContent).toBe("MCP");
  });

  it('marks nothing for an empty query', () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    expect(document.querySelectorAll("mark")).toHaveLength(0);
  });

  it("does not render the retired agent/growth/handoff footer", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    expect(screen.queryByTestId("topology-index-footer")).not.toBeInTheDocument();
  });

  it("stands with its reading line and no claim while the rows are still to come, then opens them", () => {
    const props = { totalConcepts: 0, totalRelations: 0, domainCount: 0, changedSlugs: new Set<string>(), selectedId: null, onSelect: () => {}, onCollapse: () => {}, labels };
    const { rerender } = render(<TopologyIndexPanel {...props} treeResult={null} noProjectsYet agentAvailable />);
    expect(screen.getByTestId("topology-index-tree")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("topology-index-census")).not.toBeInTheDocument();
    expect(screen.queryByText(labels.emptyHint)).not.toBeInTheDocument();

    rerender(<TopologyIndexPanel {...props} treeResult={buildFixtureTree()} />);
    expect(screen.getAllByTestId("topology-index-row").length).toBeGreaterThan(1);
  });

  it("opens newly loaded root rows so the INDEX does not stop at one project line", () => {
    const empty = treeFixture([], []);
    const { rerender } = render(
      <TopologyIndexPanel
        treeResult={empty}
        totalConcepts={0}
        totalRelations={0}
        domainCount={0}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    rerender(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
  });

  /** Block import is not in INDEX (it lives in settings); this stops one line from reviving it. */
  it('does not carry the block import module in INDEX', () => {
    blockImportMounted.current = 0;
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    expect(blockImportMounted.current).toBe(0);
  });

  it("renders the project root and reveals children on caret expand", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    expect(screen.getByText("ontology-atlas")).toBeInTheDocument();
    expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
    // capability is nested under a collapsed domain by default — not yet visible
    expect(screen.queryByText("MCP Server")).not.toBeInTheDocument();

    const domainRow = screen.getByText("Onboarding & UX").closest('[data-index-row]')!;
    fireEvent.click(domainRow.querySelector("button")!);
    expect(screen.getByText("MCP Server")).toBeInTheDocument();
  });

  /**
   * A flat tree must state its shape: each treeitem carries aria-level, aria-posinset and
   * aria-setsize, since the hierarchy is only a left margin.
   */
  it("every row states its level and its place among its siblings", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const rowOf = (text: string) => screen.getByText(text).closest('[role="treeitem"]')!;
    const root = rowOf("ontology-atlas");
    expect(root.getAttribute("aria-level"), "root level").toBe("1");
    expect(root.getAttribute("aria-posinset")).toBe("1");
    expect(root.getAttribute("aria-setsize")).toBe("1");

    const withinSet = (row: Element, label: string) => {
      const pos = Number(row.getAttribute("aria-posinset"));
      const size = Number(row.getAttribute("aria-setsize"));
      expect(Number.isInteger(pos) && pos >= 1, `${label} position`).toBe(true);
      expect(pos, `${label} position within its set`).toBeLessThanOrEqual(size);
    };

    const domain = rowOf("Onboarding & UX");
    expect(domain.getAttribute("aria-level"), "a domain is one level in").toBe("2");
    withinSet(domain, "domain");

    fireEvent.click(domain.querySelector("button")!);
    const capability = rowOf("MCP Server");
    expect(capability.getAttribute("aria-level"), "a capability is two levels in").toBe("3");
    withinSet(capability, "capability");

    // No row is left silent about where it sits.
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      const label = row.textContent?.slice(0, 16) ?? "";
      expect(Number(row.getAttribute("aria-level")), `level for ${label}`).toBeGreaterThanOrEqual(1);
      withinSet(row, label);
    }
  });

  it("counts an open group's add rows among its siblings", () => {
    const treeResult = buildFixtureTree();
    const add = { action: "Add", field: "Name" };
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        onAddInGroup={async () => true}
        labels={{ ...labels, add: { domain: add, capability: add, element: add } }}
      />,
    );
    fireEvent.click(screen.getByText("Onboarding & UX").closest('[data-index-row]')!.querySelector("button")!);

    const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    expect(rows.filter((row) => row.dataset.testid === "topology-index-add-row")).toHaveLength(3);
    const setsByLevel = new Map<string, Array<{ pos: number; size: number }>>();
    for (const row of rows) {
      const level = row.getAttribute("aria-level")!;
      setsByLevel.set(level, [
        ...(setsByLevel.get(level) ?? []),
        { pos: Number(row.getAttribute("aria-posinset")), size: Number(row.getAttribute("aria-setsize")) },
      ]);
    }
    // The fixture has one group per level, so each level's rows are one sibling set.
    for (const [level, set] of setsByLevel) {
      expect(set.map((row) => row.pos), `positions at level ${level}`).toEqual(set.map((_, index) => index + 1));
      expect(set.map((row) => row.size), `set sizes at level ${level}`).toEqual(set.map(() => set.length));
    }
  });

  it("INDEX tree is a single Tab stop — roving tabindex + Arrow/Home/End move the roving focus (P0)", () => {
    // WAI-ARIA `tree` has exactly one Tab entry point, with arrow keys walking siblings.
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const rowFor = (id: string) =>
      document.querySelector(`[data-index-row="${id}"]`) as HTMLElement;
    const rowsInDomOrder = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-index-row]"));
    const tabbableRows = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('[data-index-row][tabindex="0"]'),
      );

    const project = rowFor("project:root");
    const domain = rowFor("domain:onboarding");

    // Exactly one Tab entry point, and it's the first row by default.
    expect(tabbableRows()).toEqual([project]);
    expect(domain).toHaveAttribute("tabindex", "-1");

    // ArrowDown moves the single tabindex=0 to the next visible sibling and moves DOM focus
    // with it.
    fireEvent.keyDown(project, { key: "ArrowDown" });
    expect(document.activeElement).toBe(domain);
    expect(tabbableRows()).toEqual([domain]);

    // Expanding the domain adds child rows but MUST NOT add Tab stops.
    fireEvent.click(domain.querySelector("button")!);
    expect(rowFor("capability:mcp-server")).toBeInTheDocument();
    expect(rowFor("capability:cli-entry")).toBeInTheDocument();
    expect(tabbableRows()).toEqual([domain]);

    // ArrowDown from the domain lands on its first child whatever the sort; +N rows are
    // reachable by arrow, never by Tab.
    const order = rowsInDomOrder();
    const firstChild = order[1 + 1]; // [project, domain, firstChild, ...]
    fireEvent.keyDown(domain, { key: "ArrowDown" });
    expect(document.activeElement).toBe(firstChild);

    // Home returns to the first row; End jumps to the last visible row.
    fireEvent.keyDown(firstChild, { key: "Home" });
    expect(document.activeElement).toBe(project);
    fireEvent.keyDown(project, { key: "End" });
    expect(document.activeElement).toBe(order[order.length - 1]);
  });

  it("collapses when any part of the header row is clicked, not just the chevron", () => {
    // The whole header row is the collapse toggle, not just the chevron.
    const onCollapse = vi.fn();
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={onCollapse}
        labels={labels}
      />,
    );

    const header = screen.getByTestId("topology-index-fold");
    expect(header.tagName).toBe("BUTTON");
    expect(header).toHaveAttribute("aria-expanded", "true");

    // Click the label span, not the chevron — proves the whole row is live.
    fireEvent.click(screen.getByText(labels.label));
    expect(onCollapse).toHaveBeenCalledTimes(1);

    fireEvent.click(header);
    expect(onCollapse).toHaveBeenCalledTimes(2);
  });

  it("calls onSelect with the node id when a row is clicked", () => {
    const onSelect = vi.fn();
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={onSelect}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    fireEvent.click(screen.getByText("Onboarding & UX"));
    expect(onSelect).toHaveBeenCalledWith("domain:onboarding");
  });

  it("search narrows the tree and auto-reveals matches without manual expand", async () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const search = screen.getByRole("textbox", { name: labels.searchPlaceholder });
    expect(search).toHaveAttribute("name", "topology-index-search");

    fireEvent.change(search, {
      target: { value: "agent brief" },
    });

    // The matched leaf and its ancestors stay visible: filterTreeByMatches keeps ancestors.
    await waitFor(() => expect(searchStatus()).toHaveTextContent("Matching concepts: 1"));
    expect(screen.getByText("Agent Brief")).toBeInTheDocument();
    expect(screen.getByText("MCP Server")).toBeInTheDocument();
    // sibling capability with no matching descendant is pruned out.
    expect(screen.queryByText("CLI Developer Entry")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "no such concept" } });
    await waitFor(() => expect(searchStatus()).toHaveTextContent(labels.emptyHint));
    const asked = conceptAnswers.asked.length;
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.queryByTestId("index-filter-status")).not.toBeInTheDocument();
    expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
    expect(conceptAnswers.asked).toHaveLength(asked);
  });

  it("draws the rows of the answered query while a newer one is out", async () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const search = screen.getByTestId("topology-index-search");
    fireEvent.change(search, { target: { value: "agent" } });
    await waitFor(() => expect(searchStatus()).toHaveTextContent("Matching concepts: 1"));
    conceptAnswers.hold = true;
    fireEvent.change(search, { target: { value: "cli" } });
    const tree = screen.getByTestId("topology-index-tree");
    expect(tree).toHaveAttribute("data-answered-query", "agent");
    expect(tree).toHaveAttribute("aria-busy", "true");
    const row = (id: string) => document.querySelector(`[data-index-row="${id}"]`);
    expect(row("element:agent-brief")).not.toBeNull();
    expect(row("capability:cli-entry")).toBeNull();
    await act(async () => conceptAnswers.asked.at(-1)?.answer());
    expect(tree).toHaveAttribute("data-answered-query", "cli");
    expect(tree).toHaveAttribute("aria-busy", "false");
    await waitFor(() => expect(row("element:agent-brief")).toBeNull());
    expect(row("capability:cli-entry")).not.toBeNull();
  });

  it("names the wait under the field after 400 ms of the first search, not before", () => {
    vi.useFakeTimers();
    try {
      conceptAnswers.hold = true;
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
        />,
      );
      fireEvent.change(screen.getByTestId("topology-index-search"), { target: { value: "agent" } });
      // Until the first answer the tree is the whole list.
      expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(399));
      expect(screen.queryByTestId("index-filter-pending")).not.toBeInTheDocument();
      expect(searchStatus()).toHaveTextContent("");
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId("index-filter-pending")).toHaveTextContent("searching");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the whole tree with the failure, and Search again asks once more", async () => {
    conceptAnswers.failWith = "search-failed";
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    fireEvent.change(screen.getByTestId("topology-index-search"), { target: { value: "agent" } });
    expect(await screen.findByTestId("index-filter-failed")).toHaveTextContent("searchFailed");
    expect(screen.getByTestId("topology-index-tree")).not.toHaveAttribute("data-answered-query");
    expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
    conceptAnswers.failWith = null;
    const askedBefore = conceptAnswers.asked.length;
    fireEvent.click(screen.getByTestId("index-filter-again"));
    await waitFor(() => expect(searchStatus()).toHaveTextContent("Matching concepts: 1"));
    expect(conceptAnswers.asked.length).toBe(askedBefore + 1);
    expect(screen.queryByTestId("index-filter-failed")).not.toBeInTheDocument();
  });

  it("drops the answered rows in the commit the folder changes, and folds to the new folder's answer", async () => {
    const tree = buildFixtureTree();
    // A fresh element each time, so the rerender reaches the panel.
    const panel = () => (
      <TopologyIndexPanel
        treeResult={tree}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />
    );
    const view = render(panel());
    fireEvent.change(screen.getByTestId("topology-index-search"), { target: { value: "agent" } });
    await waitFor(() => expect(searchStatus()).toHaveTextContent("Matching concepts: 1"));
    conceptAnswers.hold = true;
    conceptAnswers.folder = "b";
    view.rerender(panel());
    const drawn = screen.getByTestId("topology-index-tree");
    expect(drawn).not.toHaveAttribute("data-answered-query");
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    expect(searchStatus()).toHaveTextContent(/^$/);
    expect(screen.getByText("Onboarding & UX")).toBeInTheDocument();
    await act(async () => conceptAnswers.asked.at(-1)?.answer());
    expect(drawn).toHaveAttribute("data-answered-query", "agent");
    expect(searchStatus()).toHaveTextContent("Matching concepts: 1");
  });

  it("Escape in the search field with a query clears it and stops the keypress (search-scoped, not a canvas deselect)", async () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const input = screen.getByTestId("topology-index-search") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "agent brief" } });
    expect(input.value).toBe("agent brief");
    // the filter is active — sibling with no match is pruned
    await waitFor(() => expect(screen.queryByText("CLI Developer Entry")).not.toBeInTheDocument());

    const windowHandler = vi.fn();
    window.addEventListener("keydown", windowHandler);
    const notPrevented = fireEvent.keyDown(input, { key: "Escape", bubbles: true });
    window.removeEventListener("keydown", windowHandler);

    // query cleared, filter and its line released
    expect(input.value).toBe("");
    expect(screen.queryByTestId("index-filter-status")).not.toBeInTheDocument();
    // the keypress was consumed — the window-level topology Esc ladder never sees it
    expect(windowHandler).not.toHaveBeenCalled();
    // fireEvent returns false when preventDefault was called
    expect(notPrevented).toBe(false);
  });

  it("Escape in an EMPTY search field is not consumed — it bubbles to the window ladder", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const input = screen.getByTestId("topology-index-search") as HTMLInputElement;
    const windowHandler = vi.fn();
    window.addEventListener("keydown", windowHandler);
    fireEvent.keyDown(input, { key: "Escape", bubbles: true });
    window.removeEventListener("keydown", windowHandler);

    // nothing to clear → the keypress reaches the window (the ladder can act)
    expect(windowHandler).toHaveBeenCalledTimes(1);
  });

  it("renders the census row with the same totals passed in", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={296}
        totalRelations={508}
        domainCount={6}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const census = screen.getByTestId("topology-index-census");
    expect(census).toHaveTextContent("296");
    expect(census).toHaveTextContent("508");
    expect(census).toHaveTextContent("6");
  });

  it("leaves the first-run starter in plain-mode defaults until HomePage supplies callbacks", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={102}
        totalRelations={478}
        domainCount={6}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    expect(firstRunStarterProps.current).toMatchObject({
      // Plain-mode callbacks exist only when HomePage supplies them.
      onEnablePlainMode: undefined,
      audiencePlain: false,
    });
  });

  it("omitting recentChanges skips the segment control entirely", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    expect(screen.queryByTestId("topology-index-segment-recent")).not.toBeInTheDocument();
  });

  it("the recent-changes segment filters the tree to the given ids and keeps ancestor chains", () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        recentChanges={{ ids: new Set(["element:agent-brief"]), agentAttributedNodeId: null }}
      />,
    );

    fireEvent.click(screen.getByTestId("topology-index-segment-recent"));

    expect(screen.getByText("Agent Brief")).toBeInTheDocument();
    expect(screen.getByText("MCP Server")).toBeInTheDocument(); // ancestor chain preserved
    expect(screen.queryByText("CLI Developer Entry")).not.toBeInTheDocument(); // unrelated sibling pruned
  });

  it("switching back to 'all' restores the full tree", async () => {
    const treeResult = buildFixtureTree();
    render(
      <TopologyIndexPanel
        treeResult={treeResult}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        recentChanges={{ ids: new Set(["element:agent-brief"]), agentAttributedNodeId: null }}
      />,
    );

    fireEvent.click(screen.getByTestId("topology-index-segment-recent"));
    fireEvent.click(screen.getByTestId("topology-index-segment-all"));

    // A collapsed branch unmounts after its disclosure transition (`.ai-row-disclosure`).
    await waitForElementToBeRemoved(() => screen.queryByText("CLI Developer Entry"));
    const domainRow = screen.getByText("Onboarding & UX").closest('[data-index-row]')!;
    fireEvent.click(domainRow.querySelector("button")!);
    expect(screen.getByText("CLI Developer Entry")).toBeInTheDocument();
  });

  it("an empty recent-changes lens shows the dedicated empty hint, not the search one", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        recentChanges={{ ids: new Set(), agentAttributedNodeId: null }}
      />,
    );

    fireEvent.click(screen.getByTestId("topology-index-segment-recent"));
    expect(screen.getByText(labels.recentEmptyHint)).toBeInTheDocument();
  });

  it("P4b: renders the agent-attribution badge only on the matching row", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        recentChanges={{
          ids: new Set(["capability:mcp-server"]),
          agentAttributedNodeId: "capability:mcp-server",
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("topology-index-segment-recent"));
    expect(screen.getAllByTestId("topology-index-agent-badge")).toHaveLength(1);
  });

  it("the tidy rows are one titled list that exists only while a row does", () => {
    const { rerender } = render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        vaultLoaded
      />,
    );
    expect(screen.queryByTestId("topology-index-tidy")).not.toBeInTheDocument();

    rerender(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        brokenDocs={{ count: 6, documents: BROKEN }}
        vaultLoaded
      />,
    );
    const section = screen.getByTestId("topology-index-tidy");
    expect(section).toHaveAccessibleName(labels.tidyHeading);
    // The count opens the names, and each name opens its own document.
    expect(screen.queryByTestId("topology-index-broken-docs-list")).toBeNull();
    fireEvent.click(screen.getByTestId("topology-index-broken-docs"));
    const names = screen.getAllByTestId("topology-index-broken-doc");
    expect(names.map((name) => name.textContent)).toEqual(["Pay", "untitled.md"]);
    expect(names[0]).toHaveAttribute("href", expect.stringContaining("pay"));
  });

  it('does not render the visible count in the header, only the sr-only census', () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const fold = screen.getByTestId("topology-index-fold");
    expect(fold.textContent).not.toMatch(/\d/);
    // The sr-only census remains.
    expect(screen.getByTestId("topology-index-census")).toBeInTheDocument();
  });

  // Plain mode drops element rows, so a hint explains why a domain's counts exceed its visible
  // rows.
  describe('plainMode hint', () => {
    it("renders the quiet plain-mode hint when plainMode is true and the label is provided", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={{ ...labels, plainHint: "요소는 숨겨져 있어요" }}
          plainMode
        />,
      );
      expect(screen.getByTestId("topology-index-plain-hint")).toHaveTextContent(
        "요소는 숨겨져 있어요",
      );
    });

    it("does not render the hint in developer mode (plainMode omitted/false)", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={{ ...labels, plainHint: "요소는 숨겨져 있어요" }}
        />,
      );
      expect(screen.queryByTestId("topology-index-plain-hint")).not.toBeInTheDocument();
    });

    it("does not render the hint when plainMode is true but no label is given (backward-compat)", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          plainMode
        />,
      );
      expect(screen.queryByTestId("topology-index-plain-hint")).not.toBeInTheDocument();
    });
  });

  // Maintenance rows are hidden in the static sample and shown with a vault (or when `vaultLoaded`
  // is omitted).
  describe('vault-connected gate for maintenance controls', () => {
    it("hides maintenance rows when vaultLoaded is false", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          brokenDocs={{ count: 3, documents: BROKEN }}
          vaultLoaded={false}
        />,
      );
      expect(screen.queryByTestId("topology-index-dusty-nodes")).not.toBeInTheDocument();
      expect(screen.queryByTestId("topology-index-broken-docs")).not.toBeInTheDocument();
    });

    it("shows maintenance rows once vaultLoaded is true", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          brokenDocs={{ count: 3, documents: BROKEN }}
          vaultLoaded
        />,
      );
      expect(screen.queryByTestId("topology-index-dusty-nodes")).not.toBeInTheDocument();
      expect(screen.getByTestId("topology-index-broken-docs")).toBeInTheDocument();
    });

    /* The map's one quiet line for documents the checks caught. */
    it('names the docs that failed checks and links to each', () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          brokenDocs={{ count: 2, documents: BROKEN }}
          vaultLoaded
        />,
      );
      const row = screen.getByTestId("topology-index-broken-docs");
      expect(row).toHaveTextContent("2 docs the checks caught");
      fireEvent.click(row);
      expect(row).toHaveAttribute("aria-expanded", "true");
      expect(screen.getAllByTestId("topology-index-broken-doc")[1]).toHaveAttribute("href", expect.stringContaining("untitled"));
    });

    it('omits that line when no docs failed', () => {
      // No success badge: a row that says "0 problems" is furniture, not information.
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          brokenDocs={{ count: 0, documents: BROKEN }}
          vaultLoaded
        />,
      );
      expect(screen.queryByTestId("topology-index-broken-docs")).not.toBeInTheDocument();
    });

    it('omits that line before a folder is attached', () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          brokenDocs={{ count: 2, documents: BROKEN }}
          vaultLoaded={false}
        />,
      );
      expect(screen.queryByTestId("topology-index-broken-docs")).not.toBeInTheDocument();
    });

    it("leaves a project without a code folder to that project's own panel", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          unboundProjectNodeId="project:root"
          vaultLoaded
        />,
      );
      expect(screen.queryByTestId("topology-index-source-unbound")).not.toBeInTheDocument();
      expect(screen.queryByTestId("topology-index-tidy")).not.toBeInTheDocument();
    });

    /* Opening a folder other than the one chosen must be stated on screen. */
    it("says so when the map inside the picked project was opened instead", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          openedInsidePickedFolder="/Users/dana/my-product"
          vaultLoaded
        />,
      );
      expect(screen.getByTestId("topology-index-opened-inside")).toHaveTextContent(
        "opened-inside",
      );
    });

    /* The notice can be closed; nothing else clears it. */
    /*
     * A map with many concepts is built, so the make-a-map-from-code door would read as starting
     * over.
     */
    /*
     * `unboundProjectNodeId` is also null for a vault with no projects, which must still get the
     * door.
     */
    it("shows the door on an empty vault, where nothing has been built at all", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={0}
          totalRelations={0}
          domainCount={0}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          unboundProjectNodeId={null}
          noProjectsYet
          agentAvailable
          vaultLoaded
        />,
      );
      expect(
        (firstRunStarterProps.current as { mapUnbuilt?: boolean } | null)?.mapUnbuilt,
        'an empty vault is the state that has built nothing yet',
      ).toBe(true);
    });

    it("keeps the door away from a map that is plainly already built", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={82}
          totalRelations={115}
          domainCount={7}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          unboundProjectNodeId="project:root"
          agentAvailable
          vaultLoaded
        />,
      );
      // Asserted on the prop because this file stubs the starter module.
      expect(
        (firstRunStarterProps.current as { mapUnbuilt?: boolean } | null)?.mapUnbuilt,
        'suggesting map creation on an existing map reads as starting over',
      ).toBe(false);
    });

    it("lets the notice be closed once it has been read", () => {
      const onDismiss = vi.fn();
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          openedInsidePickedFolder="/Users/dana/my-product"
          onDismissOpenedInside={onDismiss}
          vaultLoaded
        />,
      );
      fireEvent.click(screen.getByTestId("topology-index-opened-inside-dismiss"));
      expect(onDismiss).toHaveBeenCalled();
    });

    it("stays quiet when the folder that was picked is the folder that opened", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          vaultLoaded
        />,
      );
      expect(screen.queryByTestId("topology-index-opened-inside")).not.toBeInTheDocument();
    });

    it("does not advertise the retired freshness catalog without a vault gate", () => {
      render(
        <TopologyIndexPanel
          treeResult={buildFixtureTree()}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={null}
          onSelect={() => {}}
          onCollapse={() => {}}
          labels={labels}
          {...{ dustyNodeCount: 51 }}
        />,
      );
      expect(screen.queryByTestId("topology-index-dusty-nodes")).not.toBeInTheDocument();
    });
  });
});

// Disclosure is independent from selecting a concept.
describe('TopologyIndexPanel selection and disclosure', () => {
  it('selects a closed domain without opening it, then opens it with the caret', () => {
    const onSelect = vi.fn();
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={onSelect}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    const row = document.querySelector('[data-index-row="domain:onboarding"]')!;
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledWith("domain:onboarding");
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row.querySelector("button")!);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('does not collapse an expanded row on a second click', () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const root = screen.getAllByTestId("topology-index-row")[0];
    fireEvent.click(root);
    expect(root).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(root);
    expect(root).toHaveAttribute("aria-expanded", "true");
  });

  it('says what the capability and element counts mean in place', () => {
    /* The kind definitions travel to the counts, composed from the existing glossary strings. */
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        domainCensus={new Map([["domain:onboarding", { domainCount: 0, capabilityCount: 1, elementCount: 1, total: 2 }]])}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    const counts = screen.getAllByTestId("topology-index-subcounts")[0];
    expect(counts.textContent).toContain("caps");
    expect(counts.textContent).toContain("elems");
    expect(
      counts.getAttribute("title"),
      'the counts must say what they mean',
    ).toBe(labels.subcountsTitle);
  });
});

/*
 * Only the person opens rows. A selection made elsewhere marks the nearest visible row above it,
 * so the panel never grows or scrolls when something is selected on the map.
 */
describe("TopologyIndexPanel marks a hidden selection instead of opening the tree", () => {
  const rowOf = (id: string) => document.querySelector(`[data-index-row="${id}"]`);
  const markedRows = () =>
    [...document.querySelectorAll<HTMLElement>("[data-holds-selection]")].map((row) => row.dataset.indexRow);
  const openRows = () =>
    [...document.querySelectorAll<HTMLElement>('[role="treeitem"][aria-expanded="true"]')].map((row) => row.dataset.indexRow);

  /** The panel as the page drives it: a pick selects, and the selection comes back down. */
  function Selecting({ initial = null, tree = buildFixtureTree() }: { initial?: string | null; tree?: ReturnType<typeof buildFixtureTree> }) {
    const [selectedId, setSelectedId] = useState<string | null>(initial);
    return (
      <>
        <button type="button" data-testid="select-elsewhere" onClick={() => setSelectedId("capability:cli-entry")} />
        <TopologyIndexPanel
          treeResult={tree}
          totalConcepts={4}
          totalRelations={3}
          domainCount={1}
          changedSlugs={new Set()}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onCollapse={() => {}}
          labels={labels}
        />
      </>
    );
  }

  it("keeps the rows closed and marks the nearest visible row above the selection", () => {
    render(<Selecting initial="element:agent-brief" />);

    expect(rowOf("element:agent-brief"), "a selection opened its branch").toBeNull();
    expect(rowOf("domain:onboarding")).toHaveAttribute("aria-expanded", "false");
    expect(markedRows()).toEqual(["domain:onboarding"]);
    const marked = rowOf("domain:onboarding")!;
    expect(marked).toHaveTextContent(labels.holdsSelection);
    expect(marked.querySelector('[data-testid="topology-index-holds-selection-dot"]')).not.toBeNull();
  });

  it("moves the mark down as the person opens the marked row, and styles the row once visible", () => {
    render(<Selecting initial="element:agent-brief" />);

    fireEvent.click(rowOf("domain:onboarding")!.querySelector("button")!);
    expect(markedRows()).toEqual(["capability:mcp-server"]);

    fireEvent.click(rowOf("capability:mcp-server")!.querySelector("button")!);
    expect(markedRows()).toEqual([]);
    expect(rowOf("element:agent-brief")).toHaveAttribute("aria-selected", "true");
  });

  it("makes the marked row the tree's tab stop, so the keyboard starts where the selection is", () => {
    render(<Selecting initial="element:agent-brief" />);

    expect(rowOf("domain:onboarding")).toHaveAttribute("tabindex", "0");
  });

  it("marks nothing while the selected row is in view", () => {
    render(<Selecting initial="domain:onboarding" />);

    expect(markedRows()).toEqual([]);
    expect(rowOf("domain:onboarding")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByTestId("select-elsewhere"));
    expect(openRows()).toEqual(["project:root"]);
    expect(markedRows()).toEqual(["domain:onboarding"]);
  });

  it("returns the rows open before typing once a search is cleared, a pick from it included", async () => {
    render(<Selecting />);
    const search = screen.getByTestId("topology-index-search");
    const before = openRows();
    expect(before, "at rest the project is open and its domains closed").toEqual(["project:root"]);

    fireEvent.change(search, { target: { value: "Agent Brief" } });
    await waitFor(() => expect(rowOf("element:agent-brief")).not.toBeNull());
    fireEvent.click(rowOf("domain:onboarding")!.querySelector("button")!);
    fireEvent.click(rowOf("element:agent-brief")!);
    fireEvent.change(search, { target: { value: "" } });

    expect(openRows()).toEqual(before);
    expect(markedRows()).toEqual(["domain:onboarding"]);
  });

  it("marks a selection that arrived before its tree", () => {
    const empty = { roots: [], orphans: [], warnings: [] };
    const { rerender } = render(
      <TopologyIndexPanel
        treeResult={empty}
        totalConcepts={0}
        totalRelations={0}
        domainCount={0}
        changedSlugs={new Set()}
        selectedId="element:agent-brief"
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );
    rerender(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId="element:agent-brief"
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
      />,
    );

    expect(rowOf("element:agent-brief")).toBeNull();
    expect(markedRows()).toEqual(["domain:onboarding"]);
  });
});

/* At rest the panel is five blocks: header, search, tabs, tree and the footer. */
describe("TopologyIndexPanel at rest", () => {
  it("holds five blocks and only the project's own rows, with no folder line after the read", () => {
    render(
      <TopologyIndexPanel
        treeResult={buildFixtureTree()}
        totalConcepts={4}
        totalRelations={3}
        domainCount={1}
        changedSlugs={new Set()}
        selectedId={null}
        onSelect={() => {}}
        onCollapse={() => {}}
        labels={labels}
        recentChanges={{ ids: new Set(), agentAttributedNodeId: null }}
        sourceName="my-vault"
        sourceLoadProgress={null}
        brokenDocs={{ count: 2, documents: BROKEN }}
        unboundProjectNodeId="project:root"
        vaultLoaded
      />,
    );
    const panel = screen.getByTestId("topology-index-panel");
    const blocks = [...panel.children].filter((child) => !child.classList.contains("sr-only"));
    expect(blocks).toHaveLength(5);
    expect(screen.queryByTestId("topology-index-source")).not.toBeInTheDocument();
    expect(screen.getAllByRole("treeitem").map((row) => row.dataset.indexRow)).toEqual([
      "project:root",
      "domain:onboarding",
    ]);
    expect(screen.getByTestId("topology-index-tidy").querySelectorAll("button, a")).toHaveLength(1);
  });
});
