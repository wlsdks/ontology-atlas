/**
 * The page's mocks and render helper, shared by its test files. Imported first, so the
 * mocks are registered before the page and its dependencies load.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";

import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { LocalVaultProvider } from "@/entities/vault-session";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { vi } from "vitest";
import enMessages from "../../messages/en.json";
import { ProjectDetailPage } from "@/views/project-detail/ui/ProjectDetailPage";

// Mocking both router and search params breaks the replace → re-render loop, so it is reconnected here.
const nav = vi.hoisted(() => ({ search: "", version: 0 }));

vi.mock("@/shared/lib/navigation/use-committed-address", () => ({
  useCommittedAddress: () => ({ pathname: "/", searchString: nav.search === "" ? "" : `?${nav.search}` }),
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: (href: string) => {
      hoistedMocks.replacedTo.push(href);
      nav.search = href.startsWith("?") ? href.slice(1) : "";
      nav.version += 1;
    } }) };
});

vi.mock("@/features/taxonomy", () => ({
  useTaxonomy: () => ({
    categoryLabel: (id?: string) => id ?? "—",
    statusLabel: (id?: string) => id ?? "—",
    categories: [],
    statuses: [],
  }),
}));

// The real hook reaches the desktop bridge.
vi.mock("@/views/project-detail/lib/use-project-agent", () => ({
  useProjectAgent: () => hoistedMocks.agent,
}));
vi.mock("@/views/project-detail/ui/ProjectAgentDock", () => ({
  ProjectAgentDock: ({ open, openingRequest }: { open: boolean; openingRequest: { text: string } | null }) => (
    <div data-testid="project-agent-dock-frame" data-dock-state={open ? "open" : "empty"}>
      {openingRequest?.text}
    </div>
  ),
}));
// Only an installed-app handle carries the native `rootPath` the dock needs.
vi.mock("@/entities/vault-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/vault-session")>();
  return {
    ...actual,
    useLocalVaultState: (...keys: Parameters<typeof actual.useLocalVaultState>) => {
      const state = actual.useLocalVaultState(...keys);
      return hoistedMocks.handle ? { ...state, handle: hoistedMocks.handle as unknown as FileSystemDirectoryHandle } : state;
    },
  };
});
export function ontologyNode(
  id: string,
  kind: string,
  projectIds: string[] = [],
  title?: string,
) {
  return {
    id,
    title: title ?? id,
    kind,
    projectIds,
    evidenceIds: [],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

export function containsEdge(from: string, to: string) {
  return {
    id: `${from}--contains-->${to}`,
    from,
    to,
    type: "contains",
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

export const SLUG = "ontology-atlas";
export const BASE_NODES = [
  ontologyNode(`project:${SLUG}`, "project", [], "ontology-atlas"),
  ontologyNode("domain:views", "domain", [SLUG], "Views"),
  ontologyNode("capability:mcp-server", "capability", [SLUG], "MCP Server"),
  ontologyNode("element:cli", "element", [SLUG], "CLI"),
  ontologyNode("element:cli-2", "element", [SLUG], "CLI 2"),
  ontologyNode("document:readme", "document", [SLUG], "README"),
];

export const BASE_EDGES = [
  containsEdge("domain:views", "capability:mcp-server"),
  containsEdge("domain:views", "element:cli"),
  containsEdge("capability:mcp-server", "element:cli-2"),
];

const hoistedMocks = vi.hoisted(() => ({
  evidenceReads: 0,
  insightPending: false,
  insightNodes: [] as unknown[],
  insightEdges: [] as unknown[],
  evidence: {
    availability: "app-only" as "measured" | "reading" | "app-only" | "unreadable" | "no-paths",
    states: new Map<string, "current" | "stale" | "unknown">(),
    movedPaths: new Map<string, string>(),
    stalePaths: new Map<string, { path: string; gone: boolean; changedAt: string | null; documentChangedAt: string | null }>(),
    untold: new Map<string, unknown>(),
  },
  recent: { reading: false, windowDays: 7, rows: [] as { id: string; changedAtMs: number }[], recentNodeIds: new Set<string>() },
  docDates: { reading: false, index: new Map<string, string>() },
  reviewRows: [] as ReviewQueueRow[],
  conceptGaps: { documents: new Set<string>(), definition: new Set<string>(), domain: new Set<string>() },
  canEdit: false,
  vaultBody: null as string | null,
  projects: [] as ReturnType<typeof baseProject>[],
  projectsMode: "static" as "static" | "local",
  /** Where the Overview door leads in this folder, as `useProjectsDoorAddress` answers; null for the list. */
  doorAddress: null as AppAddress | null,
  /** Each address a move replaced the page with, without the language. */
  replacedTo: [] as string[],
  vaultDocs: [] as unknown[],
  vaultManifest: null as { docs: unknown[]; sources: unknown[] } | null,
  handle: null as { rootPath: string } | null,
  agent: {
    route: "unavailable",
    runtime: null,
    runtimes: [],
    runtimeId: null,
    setRuntimeId: vi.fn(),
    mcpServers: [],
    open: false,
    setOpen: vi.fn(),
    openingRequest: null,
    start: vi.fn(),
  } as Record<string, unknown>,
}));

vi.mock("@/features/vault-ontology", async () => {
  const { useUntoldPhrase } = await import("@/features/vault-ontology/model/use-untold-phrase");
  const { projectHoldings } = await import("@/views/project-detail/model/domain-composition");
  const { projectFactsDouble } = await import("@/tests/helpers/project-facts-double");
  return {
  useUntoldPhrase,
  // The page waits for Rust's answer; here it is in hand at once, or never while pending.
  useFolderAnswer: (input: string | null) => {
    const { insightPending, insightNodes, insightEdges } = hoistedMocks;
    if (input === null || insightPending) return null;
    const nodes = insightNodes as KnowledgeGraphNode[];
    return projectHoldings(nodes, projectFactsDouble(nodes, insightEdges as KnowledgeGraphEdge[], input.split(" ").at(-1)!));
  },
  useOntologyInsight: () => ({
    insight: hoistedMocks.insightPending
      ? null
      : { nodes: hoistedMocks.insightNodes, edges: hoistedMocks.insightEdges },
    error: null,
  }),
  useMapEvidenceStates: () => {
    hoistedMocks.evidenceReads += 1;
    return hoistedMocks.evidence;
  },
  useAdaptiveRecentChanges: () => hoistedMocks.recent,
  useVaultConceptGaps: () => hoistedMocks.conceptGaps,
  useVaultDocDates: () => hoistedMocks.docDates,
  useReviewRows: () => ({ rows: hoistedMocks.reviewRows, reading: false }),
  };
});

vi.mock("@/features/project-data-source", () => ({
  useRecordSelectedProject: () => {},
  useProjectsDoorAddress: () => hoistedMocks.doorAddress,
  useProjects: () => ({
    projects: hoistedMocks.projects,
    loaded: true,
    error: null,
    mode: hoistedMocks.projectsMode,
  }),
  useProjectMutations: () => ({
    canCreate: false,
    canEdit: hoistedMocks.canEdit,
    canDelete: false,
    mode: "static",
    updateProject: vi.fn(),
    patchProject: vi.fn(),
  }),
  useProjectBody: () => ({ body: hoistedMocks.vaultBody }),
  useVaultDocs: () => hoistedMocks.vaultDocs,
  useVaultManifest: () => hoistedMocks.vaultManifest,
}));

export function projectDoc(slug: string, projectSlug: string) {
  return {
    slug,
    path: `docs/ontology/${slug}.md`,
    title: projectSlug,
    tags: [],
    frontmatter: { kind: "project", slug: projectSlug },
    headings: [],
    excerpt: "",
    wordCount: 0,
    updatedAt: "2026-01-02T00:00:00.000Z",
    linksOut: [],
  };
}

export function baseProject() {
  return {
    slug: SLUG,
    noteSlug: "project",
    name: "ontology-atlas",
    description: "A local-first ontology workbench",
    tags: [],
    stack: [],
    links: [],
    dependencies: [] as string[],
    screenshots: [],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  };
}

/** The one render harness: hand-written copies missed a new provider. */
type PageOverrides = {
  related?: ReturnType<typeof baseProject>[];
  project?: Partial<React.ComponentProps<typeof ProjectDetailPage>["initialProject"]>;
};

/** The page as `renderPage` mounts it, for a `rerender` after the mocks change. */
export function pageElement(overrides: PageOverrides = {}) {
  const project = { ...baseProject(), ...overrides.project };
  return (
    // The read-only line's folder door reads vault context.
    <IntlProvider locale="en" messages={enMessages}>
      <LocalVaultProvider>
      <ProjectDetailPage
        slug={SLUG}
        initialProject={project}
        initialRelated={overrides.related ?? []}
      />
      </LocalVaultProvider>
    </IntlProvider>
  );
}

export function renderPage(overrides: PageOverrides = {}) {
  const project = { ...baseProject(), ...overrides.project };
  // The static source lists the project too, or the page settles to not-found after a press.
  if (hoistedMocks.projectsMode === "static" && hoistedMocks.projects.length === 0) {
    hoistedMocks.projects = [project as ReturnType<typeof baseProject>, ...(overrides.related ?? [])];
  }
  return render(pageElement(overrides));
}

export function openMoreMenu() {
  fireEvent.click(screen.getByTestId("project-detail-more"));
  return screen.getByTestId("project-detail-more-menu");
}

/** The state every case starts from. */
export function resetProjectDetailMocks() {
  nav.search = "";
  hoistedMocks.evidenceReads = 0;
  hoistedMocks.insightPending = false;
  hoistedMocks.evidence = { availability: "app-only", states: new Map(), movedPaths: new Map(), stalePaths: new Map(), untold: new Map() };
  hoistedMocks.recent = { reading: false, windowDays: 7, rows: [], recentNodeIds: new Set() };
  hoistedMocks.conceptGaps = { documents: new Set(), definition: new Set(), domain: new Set() };
  hoistedMocks.docDates = { reading: false, index: new Map() };
  hoistedMocks.reviewRows = [];
  hoistedMocks.vaultBody = null;
  hoistedMocks.projects = [];
  hoistedMocks.projectsMode = "static";
  hoistedMocks.doorAddress = null;
  hoistedMocks.replacedTo = [];
  hoistedMocks.vaultDocs = [];
  hoistedMocks.vaultManifest = null;
  hoistedMocks.handle = null;
  hoistedMocks.agent = {
    route: "unavailable",
    runtime: null,
    runtimes: [],
    runtimeId: null,
    setRuntimeId: vi.fn(),
    mcpServers: [],
    open: false,
    setOpen: vi.fn(),
    openingRequest: null,
    start: vi.fn(),
  };
}

/** The mocks' shared state; each case resets it with `resetProjectDetailMocks`. */
export const mocks = hoistedMocks;

