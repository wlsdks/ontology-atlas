import {
  BASE_EDGES,
  BASE_NODES,
  SLUG,
  baseProject,
  containsEdge,
  mocks,
  ontologyNode,
  openMoreMenu,
  pageElement,
  projectDoc,
  renderPage,
  resetProjectDetailMocks,
} from "../../../../tests/helpers/project-detail-page-harness";
import { IntlProvider } from "use-intl";
import { LocalVaultProvider } from "@/entities/vault-session";
import enMessages from "../../../../messages/en.json";
import { ProjectDetailPage } from "./ProjectDetailPage";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "@/shared/ui/toast/toast";
import { waitFor } from "@/tests/helpers/wait-for";
import { beforeEach, describe, expect, it, vi } from "vitest";

const detail = enMessages.projectPages.detail;
/** Every focusable tile and fold the map draws, in its tab order. */
const mapButtons = () => [...screen.getByTestId("project-detail-map").querySelectorAll<HTMLButtonElement>("button")];

function readyAgent() {
  return {
    route: "agent",
    runtime: { id: "claude", label: "Claude" },
    runtimes: [{ id: "claude", label: "Claude" }],
    runtimeId: "claude",
    setRuntimeId: vi.fn(),
    mcpServers: [],
    open: false,
    setOpen: vi.fn(),
    openingRequest: null,
    start: vi.fn(),
  };
}

describe("ProjectDetailPage", () => {
  beforeEach(resetProjectDetailMocks);

  it("reads no evidence for a slug that names no project", () => {
    mocks.projectsMode = "local";
    mocks.projects = [];
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LocalVaultProvider>
          <ProjectDetailPage slug="missing" />
        </LocalVaultProvider>
      </IntlProvider>,
    );
    expect(screen.queryByTestId("project-detail-header")).not.toBeInTheDocument();
    expect(mocks.evidenceReads).toBe(0);
  });

  it("holds the composition back while the bundled sample downloads instead of claiming no domains", () => {
    mocks.insightPending = true;
    renderPage();

    expect(screen.getByTestId("project-detail-composition-pending")).toBeInTheDocument();
    expect(screen.getByTestId("project-detail-legend")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("project-detail-legend-domains")).not.toBeInTheDocument();
    expect(screen.queryByText(detail.domainEmptyTitle)).not.toBeInTheDocument();
  });

  it("clears the same slug's static initial fact once the local source settles, and leaves for the list", async () => {
    mocks.insightNodes = [];
    mocks.insightEdges = [];
    mocks.projectsMode = "local";
    renderPage();

    await waitFor(() => expect(mocks.replacedTo.at(-1)).toBe("/projects/"));
    // The page clears the project one step after it asks to leave.
    await waitFor(() => expect(screen.queryByRole("heading", { name: "ontology-atlas" })).not.toBeInTheDocument());
  });

  it("lands on the folder's own project, never on an error, when the address names a project the folder does not hold", async () => {
    mocks.projectsMode = "local";
    mocks.projects = [baseProject()];
    mocks.doorAddress = { to: "/$locale/project/fallback/", search: { slug: SLUG } };
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LocalVaultProvider>
          <ProjectDetailPage slug="storefront" />
        </LocalVaultProvider>
      </IntlProvider>,
    );

    await waitFor(() => expect(mocks.replacedTo.at(-1)).toBe(`/project/fallback/?slug=${SLUG}`));
    expect(new Set(mocks.replacedTo), "every move goes to the same place").toEqual(new Set([`/project/fallback/?slug=${SLUG}`]));
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("names a project whose file left while it was open, and follows it to the list, not to another project", async () => {
    mocks.projectsMode = "local";
    mocks.projects = [baseProject(), { ...baseProject(), slug: "other", name: "Other" }];
    mocks.doorAddress = { to: "/$locale/project/fallback/", search: { slug: "other" } };
    const page = () => <IntlProvider locale="en" messages={enMessages}><ToastProvider>{pageElement()}</ToastProvider></IntlProvider>;
    const { rerender } = render(page());
    await screen.findByRole("heading", { level: 1 });
    mocks.projects = mocks.projects.slice(1);
    rerender(page());
    await waitFor(() => expect(mocks.replacedTo.at(-1)).toBe("/projects/"));
    expect(mocks.replacedTo).not.toContain("/project/fallback/?slug=other");
    expect(await screen.findByText("ontology-atlas is no longer in this folder. Showing the list of projects.")).toBeInTheDocument();
  });

  it("dates the project by Git, and says no date while Git is asked", () => {
    mocks.docDates = { reading: true, index: new Map() };
    const { unmount } = renderPage();
    expect(screen.getByTestId("project-detail-updated")).toBeEmptyDOMElement();
    unmount();

    mocks.docDates = { reading: false, index: new Map([["project", "2025-03-04T12:00:00.000Z"]]) };
    renderPage();
    expect(screen.getByTestId("project-detail-updated")).toHaveTextContent("Mar 4, 2025");
  });

  it("opens this project's own document from the menu, or the folder's documents when none is known", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultDocs = [projectDoc("project", SLUG)];
    const { unmount } = renderPage();
    openMoreMenu();
    expect(screen.getByTestId("project-detail-docs-vault-link")).toHaveAttribute("href", "/docs/?slug=project&via=project%3Aontology-atlas");
    unmount();

    mocks.vaultDocs = [];
    renderPage();
    openMoreMenu();
    expect(screen.getByTestId("project-detail-docs-vault-link")).toHaveAttribute("href", "/docs/?via=project%3Aontology-atlas");
  });

  it("leads with one filled map action, then the hand-off copy, and keeps the rest in one menu", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.canEdit = true;
    renderPage();

    const mapLink = screen.getByTestId("project-detail-topology-link");
    const handoff = screen.getByTestId("project-detail-handoff-copy");
    expect(mapLink.compareDocumentPosition(handoff)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(mapLink.className).toContain("--color-indigo-brand");
    expect(handoff.className).not.toContain("--color-indigo-brand");

    const menu = openMoreMenu();
    expect(within(menu).getAllByRole("menuitem").map((item) => item.getAttribute("data-testid"))).toEqual([
      "project-detail-quick-edit",
      "project-detail-docs-vault-link",
      "project-detail-brief-ask",
      "project-detail-handoff-preview",
      "project-detail-copy-path",
      "project-detail-new-project",
    ]);
    const addProject = screen.getByTestId("project-detail-new-project");
    expect(addProject).toHaveTextContent(detail.addProject);
    expect(addProject.getAttribute("href")).toMatch(/^\/project\/new\//);
  });

  it("copies the project's file inside the folder, not an address only this window opens", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText } });
    try {
      renderPage();
      openMoreMenu();
      fireEvent.click(screen.getByTestId("project-detail-copy-path"));
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(`${baseProject().noteSlug}.md`));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("is titled with the tab's name and, with one project, offers no door to the list", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    renderPage();

    expect(detail.topBarProjectsLabel).toBe(enMessages.navRail.projects);
    expect(document.querySelector("[data-page-title]")).toHaveTextContent(enMessages.navRail.projects);
    expect(screen.queryByTestId("project-detail-switch")).toBeNull();
    expect(document.querySelector('a[href="/projects/"]')).toBeNull();
  });

  it("with several projects the bar leads to the list to choose another", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    renderPage({ related: [{ ...baseProject(), slug: "second-project", name: "Second project" }] });

    const switcher = screen.getByTestId("project-detail-switch");
    expect(switcher).toHaveTextContent(detail.topBarSwitch);
    expect(switcher).toHaveAttribute("href", "/projects/");
  });

  it("hands the overview to the agent from the page when a guarded runtime is ready", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultBody = "One paragraph.";
    mocks.handle = { rootPath: "/vault" };
    const start = vi.fn();
    mocks.agent = { ...readyAgent(), start };
    renderPage();

    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-brief-ask"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByTestId("project-detail-brief-ask-copy")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByTestId("project-detail-brief-ask-open"));
    expect(start).toHaveBeenCalledTimes(1);
    const seated = start.mock.calls[0][0] as string;
    expect(seated).toContain(`get_concepts(slugs: ["${SLUG}"]`);
    expect(seated).toContain("patch_concept");
    expect(screen.getByTestId("project-agent-dock-frame")).toHaveAttribute("data-dock-state", "empty");
  });

  it("keeps the copy path and mounts no dock when no agent can be opened here", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultBody = "One paragraph.";
    renderPage();

    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-brief-ask"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("project-detail-brief-ask-copy")).toBeInTheDocument();
    expect(within(dialog).queryByTestId("project-detail-brief-ask-open")).not.toBeInTheDocument();
    expect(screen.queryByTestId("project-agent-dock-frame")).not.toBeInTheDocument();
  });

  it("counts this project's own concepts in the legend, and keys no recent mark the map no longer draws", () => {
    mocks.insightNodes = [...BASE_NODES, ontologyNode("domain:elsewhere", "domain", ["other"], "Elsewhere")];
    mocks.insightEdges = BASE_EDGES;
    renderPage();

    const counts = ["domains", "capabilities", "elements", "relations"].map((kind) => screen.getByTestId(`project-detail-legend-${kind}`).textContent);
    expect(counts).toEqual(["Domains1", "Capabilities1", "Components2", "Relations3"]);
    expect(screen.getByTestId("project-detail-legend")).not.toHaveTextContent("Changed in 7 days");
  });

  it("says which concepts of the map no project holds, so its counts and the map's add up", () => {
    mocks.insightNodes = [...BASE_NODES, ontologyNode("domain:elsewhere", "domain", ["other"], "Elsewhere")];
    mocks.insightEdges = BASE_EDGES;
    const { unmount } = renderPage();
    expect(screen.queryByTestId("project-detail-unheld")).not.toBeInTheDocument();
    unmount();

    const adrift = Array.from({ length: 5 }, (_, at) => ontologyNode(`capability:adrift-${at}`, "capability", [], `Adrift ${at}`));
    mocks.insightNodes = [...BASE_NODES, ...adrift];
    renderPage();
    expect(screen.getByTestId("project-detail-legend-capabilities")).toHaveTextContent("Capabilities1");
    const line = screen.getByTestId("project-detail-unheld");
    expect(line).toHaveTextContent("These counts leave out 5 concepts linked to no project, and their relations: Adrift 0, Adrift 1, Adrift 2 and 2 more");
    expect(within(line).getByRole("link", { name: "Adrift 0" }).getAttribute("href")).toContain("capability%3Aadrift-0");
  });

  it("has one door to the project's own node on the map", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    renderPage();

    const href = `/topology/?p=${encodeURIComponent(`project:${SLUG}`)}`;
    expect(screen.getByTestId("project-detail-topology-link")).toHaveAttribute("href", href);
    expect(screen.getAllByRole("link").filter((link) => link.getAttribute("href") === href)).toHaveLength(1);
  });

  it("keeps the project name the page's level-1 heading when it is editable", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.canEdit = true;
    renderPage();

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveAccessibleName("ontology-atlas");
    expect(within(heading).getByRole("button", { name: "ontology-atlas" })).toBeInTheDocument();
  });

  it("draws every domain as a column of concept tiles, largest first, and the elements a domain holds alone in one group", () => {
    mocks.insightNodes = [
      ...BASE_NODES,
      ontologyNode("domain:storage", "domain", [SLUG], "Storage"),
      ontologyNode("capability:sync", "capability", [SLUG], "Sync"),
      ontologyNode("element:queue", "element", [SLUG], "Queue"),
    ];
    mocks.insightEdges = [...BASE_EDGES, containsEdge("domain:storage", "capability:sync"), containsEdge("capability:sync", "element:queue")];
    renderPage();

    const blocks = screen.getAllByTestId("project-detail-domain-block");
    expect(blocks.map((block) => block.getAttribute("data-domain-id"))).toEqual(["domain:views", "domain:storage"]);
    expect(blocks.map((block) => within(block).getByTestId("project-detail-domain-total").textContent)).toEqual(["3", "2"]);
    expect(within(blocks[0]).getAllByTestId("project-detail-capability-cell").map((cell) => cell.getAttribute("aria-label"))).toEqual(["MCP Server, 1 component, capability"]);
    // One tile per concept: the capability's element under it, then the domain's own element in a group with no capability.
    expect(within(blocks[0]).getAllByTestId("project-detail-element-tile").map((tile) => tile.textContent)).toEqual([`CLI 2 ${detail.tileNoPath}`, `CLI ${detail.tileNoPath}`]);
    expect(within(blocks[0]).getAllByTestId("project-detail-group").map((group) => group.getAttribute("data-cell-id"))).toEqual(["capability:mcp-server", "domain:views#loose"]);
    expect(within(blocks[1]).getByTestId("project-detail-capability-cell")).toHaveTextContent("Sync");
    expect(within(blocks[1]).getByTestId("project-detail-element-tile")).toHaveTextContent("Queue");
  });

  it("seats a selected capability's inspector beside the map, with its doors out, and clears it by Escape or a second press", () => {
    mocks.insightNodes = [...BASE_NODES.filter((node) => node.id !== "capability:mcp-server"), { ...ontologyNode("capability:mcp-server", "capability", [SLUG], "MCP Server"), evidenceIds: ["capabilities/mcp-server"] }];
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultDocs = [{ slug: "capabilities/mcp-server", title: "MCP Server", frontmatter: { kind: "capability", path: "mcp/src/server.mjs" } }];
    renderPage();

    const cell = screen.getAllByTestId("project-detail-capability-cell")[0];
    fireEvent.click(cell);
    expect(cell).toHaveAttribute("aria-pressed", "true");
    const inspector = screen.getByTestId("project-detail-inspector");
    expect(within(inspector).getByRole("heading", { name: "MCP Server" })).toBeInTheDocument();
    expect(inspector).toHaveTextContent("mcp/src/server.mjs");
    expect(within(inspector).getAllByTestId("project-detail-inspector-element").map((row) => row.textContent)).toEqual(["CLI 2"]);
    expect(within(inspector).getByTestId("project-detail-inspector-map")).toHaveAttribute("href", "/topology/?mode=focus&p=capability%3Amcp-server");
    expect(within(inspector).getByTestId("project-detail-inspector-document").getAttribute("href")).toContain("slug=capabilities%2Fmcp-server");
    // Other groups step back while one is selected; the lists stay beside it.
    expect(screen.getAllByTestId("project-detail-group")[1].className).toContain("opacity-[.42]");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Laid over the side column's top, out of its flow: the lists under it keep their places.
    expect(screen.getByTestId("project-detail-inspector-seat").className).toMatch(/\babsolute\b/);
    expect(screen.getByTestId("project-detail-now").firstElementChild).toContainElement(screen.getByTestId("project-detail-drift"));
    expect(screen.getByTestId("project-detail-changed-heading")).toBeInTheDocument();

    fireEvent.keyDown(cell, { key: "Escape" });
    expect(cell).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(cell);
    fireEvent.click(cell);
    expect(cell).toHaveAttribute("aria-pressed", "false");
  });

  it("closes Edit project info alone on Escape and keeps the part chosen behind it", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.canEdit = true;
    renderPage();
    const cell = screen.getAllByTestId("project-detail-capability-cell")[0];
    fireEvent.click(cell);
    expect(cell).toHaveAttribute("aria-pressed", "true");
    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-quick-edit"));
    const edit = await screen.findByTestId("public-quick-edit-surface");
    expect(edit).toContainElement(document.activeElement as HTMLElement);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await waitFor(() => expect(screen.queryByTestId("public-quick-edit-surface")).toBeNull());
    expect(cell).toHaveAttribute("aria-pressed", "true");
  });

  it("folds the concepts a domain has no room for into one chip that says how many, whose list leads to each capability", async () => {
    const giantElements = Array.from({ length: 200 }, (_, index) => ontologyNode(`element:g${index}`, "element", [SLUG], `G ${index}`));
    const tiny = Array.from({ length: 40 }, (_, index) => ontologyNode(`capability:t${index}`, "capability", [SLUG], `Tiny ${String(index).padStart(2, "0")}`));
    mocks.insightNodes = [
      ontologyNode("domain:views", "domain", [SLUG], "Views"),
      ontologyNode("capability:giant", "capability", [SLUG], "Giant"),
      ...giantElements,
      ...tiny,
    ];
    mocks.insightEdges = [
      containsEdge("domain:views", "capability:giant"),
      ...giantElements.map((element) => containsEdge("capability:giant", element.id)),
      ...tiny.map((capability) => containsEdge("domain:views", capability.id)),
    ];
    renderPage();

    const fold = screen.getByTestId("project-detail-fold-cell");
    expect(fold, "words, never a bare number").toHaveTextContent(/^\d+ more concepts\d+ more/);
    const drawn = screen.getAllByTestId("project-detail-capability-cell").length + screen.getAllByTestId("project-detail-element-tile").length;
    const hidden = Number(fold.getAttribute("aria-label")!.match(/\d+/)![0]);
    expect(drawn + hidden, "every concept is drawn or folded").toBe(241);
    fireEvent.click(fold);
    const list = screen.getByTestId("project-detail-fold-inspector");
    const rows = within(list).getAllByTestId("project-detail-fold-row");
    const last = rows.at(-1)!;
    fireEvent.click(last);
    // The fold's list leaves before the capability's panel comes in.
    expect(await screen.findByTestId("project-detail-inspector")).toHaveTextContent(last.textContent!.replace(/\d+$/, ""));
    // The fold stands for the capability it holds while that one is shown.
    expect(screen.getByTestId("project-detail-fold-cell")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the chosen concept when the person comes back from its document, whose way back names this page", () => {
    mocks.insightNodes = BASE_NODES.map((node) => (node.kind === "capability" ? { ...node, evidenceIds: ["capabilities/mcp-server"] } : node));
    mocks.insightEdges = BASE_EDGES;
    const first = renderPage();
    fireEvent.click(screen.getByTestId("project-detail-capability-cell"));
    expect(screen.getByTestId("project-detail-inspector-document").getAttribute("href")).toContain("via=project%3Aontology-atlas");
    first.unmount();
    renderPage();
    expect(screen.getByTestId("project-detail-inspector")).toHaveTextContent("MCP Server");
  });

  it("marks and counts to review every kind of concept, and says the folder's whole beside this project's part", () => {
    const [part] = BASE_NODES.filter((node) => node.kind === "element");
    const elsewhere = ontologyNode("capability:elsewhere", "capability", ["other"], "Elsewhere");
    mocks.insightNodes = [...BASE_NODES, elsewhere];
    mocks.insightEdges = BASE_EDGES;
    const gone = (path: string) => ({ path, gone: true, changedAt: null, documentChangedAt: null });
    mocks.evidence = {
      availability: "measured",
      states: new Map([[part.id, "stale"], [elsewhere.id, "stale"]]),
      movedPaths: new Map(),
      stalePaths: new Map([[part.id, gone("src/part.ts")], [elsewhere.id, gone("src/elsewhere.ts")]]),
      untold: new Map(),
    };
    renderPage();

    expect(screen.getByTestId("project-detail-to-check-link")).toHaveTextContent("1 to review of 2 in this folder");
    expect(screen.getByTestId("project-detail-domain-to-review")).toHaveTextContent("1 concept to review");
    expect(screen.getByTestId("project-detail-review-legend")).toHaveTextContent(/^To review1$/);
    const marked = mapButtons().filter((button) => button.dataset.toReview === "true");
    expect(marked.map((button) => button.dataset.cellId)).toEqual([part.id]);
    expect(marked[0]).toHaveAccessibleName(/To review/);
  });

  it("ticks nothing off and counts no 0 while a concept of this project could not be compared", () => {
    const [part] = BASE_NODES.filter((node) => node.kind === "element");
    const elsewhere = ontologyNode("capability:elsewhere", "capability", ["other"], "Elsewhere");
    mocks.insightNodes = [...BASE_NODES, elsewhere];
    mocks.insightEdges = BASE_EDGES;
    const measured = { availability: "measured" as const, states: new Map(), movedPaths: new Map(), stalePaths: new Map(), untold: new Map([[part.id, {}], [elsewhere.id, {}]]) };
    mocks.evidence = measured;
    const first = renderPage();
    expect(screen.getByTestId("project-detail-to-check-link")).toHaveTextContent(/^1 not compared with code$/);
    expect(screen.queryByTestId("project-detail-review-legend")).toBeNull();
    first.unmount();
    mocks.evidence = { ...measured, states: new Map([[part.id, "current"]]), untold: new Map([[elsewhere.id, {}]]) };
    renderPage();
    expect(screen.getByTestId("project-detail-to-check-empty")).toBeInTheDocument();
    expect(screen.getByTestId("project-detail-review-legend")).toHaveTextContent(/^To review0$/);
  });

  it("writes its day on every changed row, and dates the project by the newest change to what it holds", () => {
    mocks.insightNodes = BASE_NODES.map((node) => (node.id === "element:cli" ? { ...node, evidenceIds: ["elements/cli"] } : node));
    mocks.docDates = { reading: false, index: new Map([["project", "2025-03-04T12:00:00.000Z"], ["elements/cli", new Date().toISOString()]]) };
    mocks.insightEdges = BASE_EDGES;
    const [first, second, third] = BASE_NODES;
    const days = [[first, 0], [second, 0], [third, 2]] as const;
    mocks.recent = { reading: false, windowDays: 7, rows: days.map(([node, days]) => ({ id: node.id, changedAtMs: Date.now() - days * 86_400_000 })), recentNodeIds: new Set() };
    renderPage();

    expect(screen.getAllByTestId("project-detail-changed-age").map((age) => age.textContent)).toEqual(["today", "today", "2d ago"]);
    expect(screen.getByTestId("project-detail-updated")).toHaveTextContent("Last changed today");
    expect(screen.getAllByTestId("project-detail-changed-row").map((row) => row.getAttribute("aria-label")!.split(", ").at(-1))).toEqual(["today", "today", "2d ago"]);
  });

  it("clears a selection whose capability left the vault, and keeps one tab stop", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    const { rerender } = renderPage();
    fireEvent.click(screen.getAllByTestId("project-detail-capability-cell")[0]);
    expect(screen.getByTestId("project-detail-inspector")).toBeInTheDocument();

    mocks.insightNodes = BASE_NODES.filter((node) => node.id !== "capability:mcp-server");
    mocks.insightEdges = BASE_EDGES.filter((edge) => edge.to !== "capability:mcp-server" && edge.from !== "capability:mcp-server");
    rerender(pageElement());
    // The inspector leaves on its exit motion.
    await waitFor(() => expect(screen.queryByTestId("project-detail-inspector")).not.toBeInTheDocument());
    expect(mapButtons().filter((button) => button.tabIndex === 0)).toHaveLength(1);
    // Cleared, not hidden: the capability coming back does not reopen it.
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    rerender(pageElement());
    expect(screen.queryByTestId("project-detail-inspector")).not.toBeInTheDocument();
  });

  it("walks the tiles with the arrow keys on one tab stop", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    renderPage();

    const tiles = mapButtons();
    expect(tiles.map((tile) => tile.tabIndex)).toEqual([0, -1, -1]);
    tiles[0].focus();
    fireEvent.keyDown(tiles[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tiles[1]);
    expect(tiles.map((tile) => tile.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("says once, in the counts' tooltip, that nested domains count a concept twice", () => {
    mocks.insightNodes = [...BASE_NODES, ontologyNode("domain:outer", "domain", [SLUG], "Outer")];
    mocks.insightEdges = [containsEdge("domain:outer", "domain:views"), ...BASE_EDGES];
    renderPage();

    expect(document.querySelectorAll(`[title="${detail.domainOverlapNote}"]`)).toHaveLength(1);
  });

  it("unfolds nothing in place: no tablist, no details, and the hand-off preview is a dialog", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultBody = "One paragraph.";
    const { container } = renderPage();

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("[aria-expanded='true']")).toBeNull();
    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-handoff-preview"));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText((_, element) => element?.tagName === "PRE" && element.textContent!.includes(`get_concepts({slugs:["${SLUG}"]})`)),
    ).toBeInTheDocument();
  });

  it("names a connected project in the menu only when dependencies point at another known project", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    const { unmount } = renderPage();
    openMoreMenu();
    expect(screen.queryByTestId("project-detail-connected")).not.toBeInTheDocument();
    unmount();

    // The folder lists what this render shows: the page reads its project and neighbours from it.
    mocks.projects = [];
    const related = [{ ...baseProject(), slug: "sibling", name: "Sibling Project" }];
    renderPage({ project: { dependencies: ["sibling"] }, related });
    openMoreMenu();
    expect(screen.getByTestId("project-detail-connected")).toHaveTextContent(`${detail.connectedTitle} · Sibling Project`);
  });

  it("offers quick edit in the menu only when the data source mode allows editing", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;

    mocks.canEdit = false;
    const { unmount } = renderPage();
    openMoreMenu();
    expect(screen.queryByTestId("project-detail-quick-edit")).not.toBeInTheDocument();
    unmount();

    mocks.canEdit = true;
    renderPage();
    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-quick-edit"));
    expect(await screen.findByTestId("public-quick-edit-surface")).toBeInTheDocument();
    expect(document.activeElement).not.toBe(screen.getByTestId("public-quick-edit-toggle"));
  });

  it("explains the read-only state instead of just omitting the edit entry point", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;

    mocks.canEdit = false;
    const { unmount } = renderPage();
    expect(screen.getByTestId("project-detail-readonly-badge")).toBeInTheDocument();
    unmount();

    mocks.canEdit = true;
    renderPage();
    expect(screen.queryByTestId("project-detail-readonly-badge")).not.toBeInTheDocument();
  });

  it("frames a project with no domains and hands building its map to the agent, or copies the instructions", () => {
    mocks.insightNodes = [];
    mocks.insightEdges = [];
    // Reading Git draws the key to the review mark over any project with a map.
    mocks.evidence = { ...mocks.evidence, availability: "reading" };
    const { unmount } = renderPage();
    const empty = screen.getByTestId("project-detail-composition-empty");
    expect(empty).toHaveTextContent(detail.domainEmptyTitle);
    expect(within(empty).getByTestId("project-detail-composition-empty-action")).toHaveAttribute("href", "/topology/?p=project%3Aontology-atlas&workbench=create");
    expect(within(empty).getByTestId("project-detail-empty-copy-prompt")).toHaveTextContent(detail.emptyCopyPrompt);
    expect(screen.queryByTestId("project-detail-review-legend")).not.toBeInTheDocument();
    expect(screen.queryByTestId("project-detail-drift")).not.toBeInTheDocument();
    unmount();

    mocks.handle = { rootPath: "/vault" };
    const start = vi.fn();
    mocks.agent = { ...readyAgent(), start };
    renderPage();
    fireEvent.click(screen.getByTestId("project-detail-empty-ask-agent"));
    expect(start).toHaveBeenCalledWith(expect.stringContaining("analyze_repo_structure"), "build");
  });

  it("says the project in one line: its description, or the first sentence of its document when it has none", () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    const { unmount } = renderPage();
    expect(screen.getByTestId("project-detail-description")).toHaveTextContent("A local-first ontology workbench");
    unmount();

    mocks.projects = [];
    mocks.vaultBody = "## What it does\n\nA store that sells one thing. It ships weekly.";
    renderPage({ project: { description: "" } });
    expect(screen.getByTestId("project-detail-description")).toHaveTextContent(/^A store that sells one thing\.$/);
  });

  it("asks to lay out an unsectioned body, with the prompt shown before it is copied", async () => {
    mocks.insightNodes = BASE_NODES;
    mocks.insightEdges = BASE_EDGES;
    mocks.vaultBody = "One paragraph.\n\nAnother paragraph.";
    mocks.vaultDocs = [projectDoc("project", SLUG)];
    renderPage();

    openMoreMenu();
    fireEvent.click(screen.getByTestId("project-detail-brief-ask"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("This overview is not laid out yet");
    const preview = dialog.querySelector("pre")?.textContent ?? "";
    expect(preview).toContain(`get_concepts(slugs: ["${SLUG}"]`);
    expect(preview).toContain("docs/ontology/project.md");
    expect(preview).toContain("expected_revision");
    expect(preview).toContain("patch_concept");
  });
});
