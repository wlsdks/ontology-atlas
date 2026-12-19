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

    it("counts a stale capability in one row to Review, and folds its cell's corner", () => {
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

      // The rows are listed in Review; the Domains page keeps the count and the way there.
      const link = screen.getByTestId("project-detail-to-check-link");
      expect(link).toHaveTextContent("1 to review · open in Review");
      expect(link.getAttribute("href")).toMatch(/\/changes\/$/);
      expect(screen.queryByTestId("project-detail-drift-row")).not.toBeInTheDocument();
      expect(screen.getByTestId("project-detail-stale-legend")).toHaveTextContent(detail.legendStale);
      const cell = cellOf("MCP Server");
      expect(cell).toHaveAttribute("data-stale", "true");
      expect(within(cell).getByTestId("project-detail-capability-fold")).toBeInTheDocument();
      expect(cell).toHaveAccessibleName(expect.stringContaining(detail.markStale));
      expect(cell).toHaveTextContent("doc 6d ago · code yesterday");
      expect(screen.getByTestId("project-detail-domain-stale")).toHaveTextContent("1");
    });

    it("says a document older than the 14-day axis in words on its cell", () => {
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

      expect(document.querySelector('[data-cell-id="capability:mcp-server"]')).toHaveTextContent("30d");
    });

    it("says the Git history could not be read in place of the tick, and draws no stale mark", () => {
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
      expect(screen.queryByText(detail.toCheckNone)).not.toBeInTheDocument();
      expect(screen.getByTestId("project-detail-drift")).toHaveTextContent(detail.toCheckEvidenceUnreadable);
      expect(cellOf("MCP Server")).not.toHaveAttribute("data-stale");
      expect(screen.queryByTestId("project-detail-stale-legend")).not.toBeInTheDocument();
      expect(screen.queryByTestId("project-detail-domain-stale")).not.toBeInTheDocument();
    });

    it("dims the fold key and says it is comparing while the Git walk reads", () => {
      mocks.insightNodes = BASE_NODES;
      mocks.insightEdges = BASE_EDGES;
      mocks.evidence = { availability: "reading", states: new Map(), movedPaths: new Map(), stalePaths: new Map() };
      renderPage();

      expect(screen.getByTestId("project-detail-stale-legend")).toHaveTextContent(detail.legendStaleReading);
      expect(screen.getByTestId("project-detail-to-check-reading")).toHaveTextContent(detail.toCheckReading);
      expect(screen.queryByTestId("project-detail-to-check-empty")).not.toBeInTheDocument();
    });

    it("counts no missing definition as a recheck: Changes does not list it", () => {
      mocks.insightNodes = [...BASE_NODES, withDoc("capability:checkout", "capability", "Checkout", "capabilities/checkout")];
      mocks.insightEdges = BASE_EDGES;
      const checkout = new Set(["capabilities/checkout"]);
      mocks.conceptGaps = { documents: checkout, definition: checkout, domain: new Set() };
      mocks.evidence = { availability: "measured", states: new Map([["capability:mcp-server", "current"]]), movedPaths: new Map(), stalePaths: new Map() };
      renderPage();

      expect(screen.getByTestId("project-detail-to-check-empty")).toHaveTextContent(detail.toCheckNone);
      expect(screen.queryByTestId("project-detail-to-check-link")).not.toBeInTheDocument();
    });

    it("counts a document the agent raised and leads to Changes", async () => {
      mocks.insightNodes = [...BASE_NODES, withDoc("capability:checkout", "capability", "Checkout", "capabilities/checkout")];
      mocks.insightEdges = BASE_EDGES;
      mocks.reviewRows = [{ slug: "capabilities/checkout", title: "Checkout", reason: "raised", note: "One capability or two?" }];
      renderPage();

      const link = await screen.findByTestId("project-detail-to-check-link");
      expect(link).toHaveAttribute("data-to-check-count", "1");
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
