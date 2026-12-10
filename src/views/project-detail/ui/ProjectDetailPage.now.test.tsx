import {
  BASE_EDGES,
  BASE_NODES,
  SLUG,
  mocks,
  ontologyNode,
  renderPage,
  resetProjectDetailMocks,
} from "../../../../tests/helpers/project-detail-page-harness";
import enMessages from "../../../../messages/en.json";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

const detail = enMessages.projectPages.detail;
const daysBefore = (days: number) => new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString();
const cellOf = (name: string) => screen.getAllByTestId("project-detail-capability-cell").find((cell) => cell.getAttribute("aria-label")?.startsWith(name))!;

describe("ProjectDetailPage", () => {
  beforeEach(resetProjectDetailMocks);

  describe("beside the map: what drifted and what changed", () => {
    const withDoc = (id: string, kind: string, title: string, docSlug: string) => ({ ...ontologyNode(id, kind, [SLUG], title), evidenceIds: [docSlug] });

    it("draws a stale capability as a document tick and a later code tick, and folds its cell's corner", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.evidence = {
        availability: "measured",
        states: new Map([["capability:mcp-server", "stale"]]),
        movedPaths: new Map([["capability:mcp-server", "mcp/src/server.mjs"]]),
        stalePaths: new Map([
          ["capability:mcp-server", { path: "mcp/src/server.mjs", gone: false, changedAt: daysBefore(1), documentChangedAt: daysBefore(6) }],
        ]),
      };
      renderPage();

      const row = screen.getByTestId("project-detail-drift-row");
      expect(row).toHaveAttribute("data-reason", "stale");
      expect(row).toHaveAttribute("title", "mcp/src/server.mjs");
      const name = within(row).getByTestId("project-detail-to-check-name");
      expect(name).toHaveAttribute("href", "/topology/?mode=focus&p=capability%3Amcp-server");
      expect(name).toHaveAccessibleName("MCP Server: document 6d ago, code yesterday");
      // Its reason is a header in words, and both times are named under the axis.
      expect(within(screen.getByTestId("project-detail-to-check-group")).getByRole("heading")).toHaveTextContent("Code changed after the document · 1");
      expect(row).toHaveTextContent(/6d ago.*yesterday/);
      // With no document of its own, the row's action opens it on the map.
      expect(within(row).getByTestId("project-detail-to-check-act")).toHaveTextContent(detail.toCheckActionCompare);
      const documentTick = within(row).getByTestId("project-detail-drift-document");
      const codeTick = within(row).getByTestId("project-detail-drift-code");
      expect(Number.parseFloat(documentTick.style.left)).toBeLessThan(Number.parseFloat(codeTick.style.left));
      expect(screen.getByTestId("project-detail-stale-legend")).toHaveTextContent(detail.legendStale);
      const cell = cellOf("MCP Server");
      expect(cell).toHaveAttribute("data-stale", "true");
      expect(within(cell).getByTestId("project-detail-capability-fold")).toBeInTheDocument();
      expect(cell).toHaveAccessibleName(expect.stringContaining(detail.markStale));
      expect(cell).toHaveTextContent("doc 6d ago · code yesterday");
      expect(screen.getByTestId("project-detail-domain-stale")).toHaveTextContent("1");
    });

    it("pins no tick for a document older than the 14-day axis and says its age in words, with no second cap", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.evidence = {
        availability: "measured",
        states: new Map([["capability:mcp-server", "stale"]]),
        movedPaths: new Map(),
        stalePaths: new Map([
          ["capability:mcp-server", { path: "mcp/src/server.mjs", gone: false, changedAt: daysBefore(1), documentChangedAt: daysBefore(30) }],
        ]),
      };
      renderPage();

      const row = screen.getByTestId("project-detail-drift-row");
      expect(within(row).queryByTestId("project-detail-drift-beyond")).not.toBeInTheDocument();
      expect(document.querySelector('[data-cell-id="capability:mcp-server"]')).toHaveTextContent("30d");
      expect(within(row).queryByTestId("project-detail-drift-document")).not.toBeInTheDocument();
      expect(within(row).getByTestId("project-detail-drift-code")).toBeInTheDocument();
    });

    it("draws no stale mark when evidence was not measured, and says nothing was found in what Atlas read", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.evidence = {
        availability: "unreadable",
        states: new Map([["capability:mcp-server", "stale"]]),
        movedPaths: new Map(),
        stalePaths: new Map([["capability:mcp-server", { path: "mcp/src/server.mjs", gone: false, changedAt: null, documentChangedAt: null }]]),
      };
      renderPage();

      expect(screen.queryByTestId("project-detail-drift-row")).not.toBeInTheDocument();
      const empty = screen.getByTestId("project-detail-to-check-empty");
      expect(empty).toHaveTextContent(detail.toCheckNone);
      expect(empty).toHaveAttribute("title", detail.toCheckEvidenceUnreadable);
      expect(cellOf("MCP Server")).not.toHaveAttribute("data-stale");
      expect(screen.queryByTestId("project-detail-stale-legend")).not.toBeInTheDocument();
      expect(screen.queryByTestId("project-detail-domain-stale")).not.toBeInTheDocument();
    });

    it("dims the fold key and holds three skeleton rows while the Git walk reads", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.evidence = { availability: "reading", states: new Map(), movedPaths: new Map(), stalePaths: new Map() };
      renderPage();

      expect(screen.getByTestId("project-detail-stale-legend")).toHaveTextContent(detail.legendStaleReading);
      expect(screen.getByTestId("project-detail-to-check-heading").nextSibling).toHaveTextContent("…");
      expect(screen.getByTestId("project-detail-to-check-reading")).toHaveTextContent(detail.toCheckReading);
      expect(screen.queryByTestId("project-detail-to-check-empty")).not.toBeInTheDocument();
    });

    it("opens every row in a dialog grouped by reason when more rows exist than fit", () => {
      const names = ["Alpha", "Beta", "Gamma", "Delta"];
      mocks.insightNodes = [...BASE_NODES, ...names.map((name) => withDoc(`capability:${name}`, "capability", name, `capabilities/${name}`))];
      mocks.insightEdges = BASE_EDGES;
      mocks.conceptFacts = new Map(names.map((name) => [`capabilities/${name}`, { findings: ["definition-missing"] }]));
      renderPage();

      expect(screen.getAllByTestId("project-detail-drift-row")).toHaveLength(3);
      expect(mocks.dialogGroupings, "a closed dialog groups nothing").toBe(0);
      fireEvent.click(screen.getByTestId("project-detail-to-check-view-all"));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText("No definition sentence · 4")).toBeInTheDocument();
      expect(within(dialog).getAllByTestId("project-detail-to-check-row")).toHaveLength(4);
    });

    it("sends a document with no definition sentence to that document, marked rather than explained", () => {
      mocks.insightNodes = [...BASE_NODES, withDoc("capability:checkout", "capability", "Checkout", "capabilities/checkout")];
      mocks.insightEdges = BASE_EDGES;
      mocks.conceptFacts = new Map([["capabilities/checkout", { findings: ["definition-missing"] }]]);
      renderPage();

      const row = screen.getByTestId("project-detail-drift-row");
      expect(row).toHaveAttribute("data-reason", "definition-missing");
      const action = within(row).getByTestId("project-detail-to-check-act");
      expect(action).toHaveTextContent(detail.toCheckActionDefine);
      expect(action.getAttribute("href")).toContain("slug=capabilities%2Fcheckout");
      expect(within(row).getByTestId("project-detail-to-check-name")).toHaveAccessibleName(`Checkout: ${detail.toCheckMarkNoDefinition}`);
      const group = screen.getByTestId("project-detail-to-check-group");
      expect(group).toHaveAttribute("data-reason", "definition-missing");
      expect(group.querySelector('[data-mark="definition-missing"]')).not.toBeNull();
    });

    it("opens a document the agent raised in /docs, with the agent's note on hover", async () => {
      mocks.insightNodes = [...BASE_NODES, withDoc("capability:checkout", "capability", "Checkout", "capabilities/checkout")];
      mocks.insightEdges = BASE_EDGES;
      mocks.vaultDocs = [
        { slug: "capabilities/checkout", title: "Checkout", frontmatter: { kind: "capability", review_state: "human_decides", review_note: "One capability or two?" } },
      ];
      renderPage();

      const row = await screen.findByTestId("project-detail-drift-row");
      expect(row).toHaveAttribute("data-reason", "raised");
      expect(row).toHaveAttribute("title", "Needs a decision: “One capability or two?”");
      const action = within(row).getByTestId("project-detail-to-check-act");
      expect(action).toHaveTextContent(detail.toCheckActionDecide);
      expect(action.getAttribute("href")).toContain("slug=capabilities%2Fcheckout");
    });

    it("places this project's changes on the lens's own axis, newest first, and draws no second mark for them in the map", () => {
      mocks.insightNodes = [...BASE_NODES, ontologyNode("capability:other", "capability", ["other"], "Other")];
      mocks.insightEdges = BASE_EDGES;
      mocks.recent = {
        reading: false,
        windowDays: 7,
        rows: [
          { id: "capability:other", agoDays: 0 },
          { id: "element:cli", agoDays: 1 },
          { id: "capability:mcp-server", agoDays: 0 },
        ],
        recentNodeIds: new Set(["capability:other", "element:cli", "capability:mcp-server"]),
      };
      renderPage();

      const heading = screen.getByTestId("project-detail-changed-heading");
      expect(heading).toHaveTextContent("Changed in 7 days");
      expect(heading.nextSibling).toHaveTextContent("2");
      const rows = screen.getAllByTestId("project-detail-changed-row");
      expect(rows).toEqual([
        screen.getByRole("link", { name: "MCP Server, today", description: "Opens it on the map." }),
        screen.getByRole("link", { name: "CLI, yesterday", description: "Opens it on the map." }),
      ]);
      expect(rows.map((row) => row.getAttribute("href"))).toEqual([
        "/topology/?mode=focus&p=capability%3Amcp-server",
        "/topology/?mode=focus&p=element%3Acli",
      ]);
      expect(screen.getByTestId("project-detail-changed-map-link")).toHaveAttribute("href", "/topology/?recent=auto");
      expect(cellOf("MCP Server")).toHaveAttribute("data-recent", "true");
      // One mark per tile, the stale fold: the list beside the map says what changed.
      expect(cellOf("MCP Server").querySelector('[data-recent-ring]')).toBeNull();
      expect(screen.queryByTestId("project-detail-domain-recent")).not.toBeInTheDocument();
    });

    it("says nothing changed only once the dates are read", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.recent = { reading: true, windowDays: 7, rows: [], recentNodeIds: new Set() };
      renderPage();

      expect(screen.getByTestId("project-detail-changed-heading").nextSibling).toHaveTextContent("…");
      expect(screen.queryByTestId("project-detail-changed-empty")).not.toBeInTheDocument();
    });

    it("lifts a cell while its row is pointed at", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.recent = { reading: false, windowDays: 7, rows: [{ id: "capability:mcp-server", agoDays: 2 }], recentNodeIds: new Set(["capability:mcp-server"]) };
      renderPage();

      const row = screen.getByTestId("project-detail-changed-row");
      fireEvent.pointerEnter(row);
      expect(cellOf("MCP Server")).toHaveAttribute("data-linked", "true");
      fireEvent.pointerLeave(row);
      expect(cellOf("MCP Server")).not.toHaveAttribute("data-linked");
    });
  });
});
