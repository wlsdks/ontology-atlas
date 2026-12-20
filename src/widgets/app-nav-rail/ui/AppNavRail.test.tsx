import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import jaMessages from "../../../../messages/ja.json";
import koMessages from "../../../../messages/ko.json";
import zhMessages from "../../../../messages/zh.json";
import { agentUsage } from "@/entities/agent-usage";
import { beginMapNavigation, cancelMapNavigation } from "@/shared/lib/navigation/map-navigation-pending";
import { DESTINATION_IDS, RAIL_ORDER, railDestinationsForVaultShape } from "@/shared/config/destinations";
import { AppNavRail } from "./AppNavRail";

const mocks = vi.hoisted(() => ({
  pathname: "/topology",
  agentActivityStatus: {
    exists: false,
    valid: false,
    stale: false,
    ageMs: null,
    heartbeat: null,
  } as {
    exists: boolean;
    valid: boolean;
    stale: boolean;
    ageMs: number | null;
    heartbeat: {
      agent: string;
      state: string;
      focus?: { ontologySlug: string | null };
    } | null;
  },
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: mocks.pathname, searchString: "" }),
}));

vi.mock("@/entities/vault-session/model/vault-provider/LocalVaultProvider", async (importOriginal) => {
  const readVault = () => ({ agentActivityStatus: mocks.agentActivityStatus });
  return {
    ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-provider/LocalVaultProvider")>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

function renderRail(ui = <AppNavRail />, locale = "ko", messages: typeof koMessages = koMessages) {
  return render(
    <IntlProvider locale={locale} messages={messages}>
      {ui}
    </IntlProvider>,
  );
}

describe("AppNavRail", () => {
  it("starts directly with destinations instead of duplicating the brand in the rail", () => {
    mocks.pathname = "/topology";
    renderRail();
    expect(screen.queryByRole("link", { name: "Ontology Atlas" })).toBeNull();
    expect(screen.queryByText("Atlas")).toBeNull();
  });

  it("renders nine destinations with ontology documents inside Library", () => {
    renderRail();
    expect(screen.getByTestId("app-nav-rail-item-map")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-architecture")).toBeInTheDocument();
    expect(screen.queryByTestId("app-nav-rail-item-docs")).not.toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-library")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-automations")).toBeInTheDocument();
    expect(screen.queryByTestId("app-nav-rail-item-insights")).not.toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-projects")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-agents")).toBeInTheDocument();
    expect(screen.queryByTestId("app-nav-rail-item-mcp")).not.toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-git")).toBeInTheDocument();
    expect(screen.queryByTestId("app-nav-rail-item-builder")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-nav-rail-agent-status")).not.toBeInTheDocument();
  });

  it("draws only the destinations the folder's shape earns", () => {
    // A wiki without a map keeps only the wiki, agent, MCP and history doors.
    renderRail(<AppNavRail visibleDestinations={new Set(["library", "automations", "agents", "git"])} />);
    expect(screen.getByTestId("app-nav-rail-item-library")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-automations")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-agents")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-git")).toBeInTheDocument();
    for (const hidden of ["map", "architecture", "docs", "projects"]) {
      expect(screen.queryByTestId(`app-nav-rail-item-${hidden}`)).not.toBeInTheDocument();
    }
  });

  it("carries the destination reading-start intent across installed-app navigation", () => {
    window.sessionStorage.clear();
    renderRail();
    const automations = screen.getByTestId("app-nav-rail-item-automations");

    expect(automations).toHaveAttribute("href", "/automations/?focus=main");
    fireEvent.click(automations);

    expect(
      JSON.parse(
        window.sessionStorage.getItem("ontology-atlas:route-focus-intent") ?? "null",
      ),
    ).toMatchObject({ surfacePath: "/automations" });

    window.sessionStorage.clear();
    fireEvent.click(automations, { metaKey: true });
    expect(
      window.sessionStorage.getItem("ontology-atlas:route-focus-intent"),
    ).toBeNull();
  });

  it('emits the navigation signal only on clicks that actually navigate', () => {
    renderRail();
    const automations = screen.getByTestId("app-nav-rail-item-automations");
    const seen: Event[] = [];
    const listener = (event: Event) => seen.push(event);
    window.addEventListener("ontology-atlas:navigation-intent", listener);
    try {
      fireEvent.click(automations);
      expect(seen).toHaveLength(1);

      // A click that opens a new tab does not leave this screen — no reason to put the map to sleep.
      fireEvent.click(automations, { metaKey: true });
      expect(seen).toHaveLength(1);
    } finally {
      window.removeEventListener("ontology-atlas:navigation-intent", listener);
    }
  });

  it("marks the current route active via aria-current + data-active", () => {
    mocks.pathname = "/automations/";
    renderRail();
    expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("app-nav-rail-item-map")).toHaveAttribute("data-active", "false");
    expect(screen.getByTestId("app-nav-rail-item-map")).not.toHaveAttribute("aria-current");
  });

  it("moves the active mark to the map on the press while the page it leaves stays current", () => {
    mocks.pathname = "/automations/";
    renderRail();
    act(() => {
      beginMapNavigation(vi.fn(), "/automations/");
    });
    try {
      expect(screen.getByTestId("app-nav-rail-item-map")).toHaveAttribute("data-active", "true");
      expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("data-active", "false");
      expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("aria-current", "page");
    } finally {
      act(() => cancelMapNavigation());
    }
    expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("data-active", "true");
  });

  it("rings one destination's running work and badges another's finished runs at once", () => {
    renderRail(<AppNavRail workRuns={[
      { destination: "library", state: "running" },
      { destination: "automations", state: "finished", count: 2 },
    ]} />);
    expect(screen.getByTestId("app-nav-rail-ring-library")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-library")).toHaveAttribute("data-work-run", "running");
    expect(screen.queryByTestId("app-nav-rail-ring-automations")).toBeNull();
    expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute("data-work-run", "finished");
    expect(screen.getByTestId("app-nav-rail-badge-automations")).toHaveTextContent("2");
  });

  it("names a running tile's percent as its card states it, and floors a bare fraction past float noise", () => {
    renderRail(<AppNavRail workRuns={[
      { destination: "map", state: "running", fraction: 0.666, percent: 67 },
      { destination: "library", state: "running", fraction: 0.58 },
    ]} />);
    expect(screen.getByTestId("app-nav-rail-item-map")).toHaveAccessibleName(/67%/);
    expect(screen.getByTestId("app-nav-rail-item-library")).toHaveAccessibleName(/58%/);
  });

  it("renders the settingsSlot passed in at the bottom of the rail", () => {
    renderRail(<AppNavRail settingsSlot={<button type="button">설정 슬롯</button>} />);
    expect(screen.getByRole("button", { name: "설정 슬롯" })).toBeInTheDocument();
  });

  // A node selected on the map carries its document deep link to the docs item.
  it("carries the selected ontology document into Library with contextAddresses.docs when provided", () => {
    renderRail(
      <AppNavRail contextAddresses={{ docs: { to: "/$locale/docs/", search: { slug: "capabilities/mcp-server" } } }} />,
    );
    expect(screen.getByTestId("app-nav-rail-item-library")).toHaveAttribute(
      "href",
      "/docs/?slug=capabilities%2Fmcp-server&focus=main",
    );
  });

  it("falls back to the default Library surface with the reading-start marker", () => {
    renderRail();
    expect(screen.getByTestId("app-nav-rail-item-library")).toHaveAttribute(
      "href",
      "/library/?focus=main",
    );
  });

  it("keeps the marked default Library surface when contextAddresses.docs is undefined", () => {
    renderRail(<AppNavRail contextAddresses={{}} />);
    expect(screen.getByTestId("app-nav-rail-item-library")).toHaveAttribute(
      "href",
      "/library/?focus=main",
    );
  });

  it("opens the folder's only project when the shell says which one it is", () => {
    renderRail(<AppNavRail contextAddresses={{ projects: { to: "/$locale/project/fallback/", search: { slug: "storefront" } } }} />);
    expect(screen.getByTestId("app-nav-rail-item-projects")).toHaveAttribute(
      "href",
      "/project/fallback/?slug=storefront&focus=main",
    );
  });

  it("preserves every destination path while adding its reading-start marker", () => {
    renderRail(
      <AppNavRail contextAddresses={{ docs: { to: "/$locale/docs/", search: { slug: "capabilities/mcp-server" } } }} />,
    );
    expect(screen.getByTestId("app-nav-rail-item-map")).toHaveAttribute(
      "href",
      "/topology/?focus=main",
    );
    expect(screen.getByTestId("app-nav-rail-item-automations")).toHaveAttribute(
      "href",
      "/automations/?focus=main",
    );
    expect(screen.getByTestId("app-nav-rail-item-projects")).toHaveAttribute(
      "href",
      "/projects/?focus=main",
    );
    expect(screen.getByTestId("app-nav-rail-item-agents")).toHaveAttribute(
      "href",
      "/agents/?focus=main",
    );
    expect(screen.getByTestId("app-nav-rail-item-architecture")).toHaveAttribute(
      "href",
      "/architecture/?focus=main",
    );
    expect(screen.getByTestId("app-nav-rail-item-git")).toHaveAttribute(
      "href",
      "/git/?focus=main",
    );
  });
});

describe("rail order, groups and hints", () => {
  const codebaseRail = railDestinationsForVaultShape({ map: true, wiki: false, organization: false });

  function drawnIds() {
    return screen.getAllByTestId(/^app-nav-rail-item-/).map((item) => item.dataset.testid?.replace("app-nav-rail-item-", ""));
  }

  function groupStartIds() {
    return screen
      .getAllByRole("listitem")
      .filter((item) => item.hasAttribute("data-rail-group-start"))
      .map((item) => item.querySelector('[data-testid^="app-nav-rail-item-"]')?.getAttribute("data-testid")?.replace("app-nav-rail-item-", ""));
  }

  it.each([
    ["en", enMessages, ["Map", "Harness", "Domains", "Wiki", "Needs input", "Agents", "Review", "Git"]],
    ["ko", koMessages, ["지도", "하네스", "도메인", "위키", "입력 필요", "에이전트", "리뷰", "Git"]],
    ["ja", jaMessages, ["マップ", "ハーネス", "ドメイン", "Wiki", "入力待ち", "エージェント", "レビュー", "Git"]],
    ["zh", zhMessages, ["地图", "Harness", "领域", "Wiki", "需要输入", "智能体", "审阅", "Git"]],
  ] as const)("reads Map, Harness, Domains, Wiki, then after a gap Needs input, Agents, Review, Git on a codebase folder in %s, with no second Agents tile", (locale, messages, labels) => {
    mocks.pathname = "/topology";
    renderRail(<AppNavRail visibleDestinations={codebaseRail} />, locale, messages as typeof koMessages);
    expect(drawnIds()).toEqual(["map", "architecture", "projects", "library", "forYou", "workStatus", "changes", "git"]);
    expect(groupStartIds()).toEqual(["forYou"]);
    expect(screen.getAllByTestId(/^app-nav-rail-item-/).map((item) => item.textContent)).toEqual(labels);
  });

  it("keeps the wiki and organization rails' Agents tile, which opens the Agents page", () => {
    renderRail(<AppNavRail visibleDestinations={railDestinationsForVaultShape({ map: false, wiki: true, organization: false })} />);
    expect(drawnIds()).toEqual(["library", "git", "agents", "automations"]);
    cleanup();
    renderRail(<AppNavRail visibleDestinations={railDestinationsForVaultShape({ map: false, wiki: false, organization: true })} />);
    expect(drawnIds()).toEqual(["today", "organizationMap", "flow", "organization", "measures", "deliverables", "git", "agents", "automations"]);
    expect(screen.getByTestId("app-nav-rail-item-agents")).toHaveTextContent(koMessages.navRail.agents);
  });

  it("places every destination in the rail's order exactly once", () => {
    expect([...RAIL_ORDER].sort()).toEqual([...DESTINATION_IDS].sort());
  });

  it("joins a one-tile group to the next, so no tile stands alone between two gaps", () => {
    renderRail(<AppNavRail visibleDestinations={railDestinationsForVaultShape({ map: false, wiki: true, organization: false })} />);
    expect(drawnIds()).toEqual(["library", "git", "agents", "automations"]);
    expect(groupStartIds()).toEqual(["git"]);
  });

  it("opens no gap when the rail holds only tools", () => {
    renderRail(<AppNavRail visibleDestinations={new Set(["agents", "git"])} />);
    expect(screen.getAllByRole("listitem").some((item) => item.hasAttribute("data-rail-group-start"))).toBe(false);
  });

  it.each(["map", "architecture", "projects", "library", "forYou", "workStatus", "changes", "git", "agents"] as const)(
    "shows %s's one-line meaning on keyboard focus, and Escape puts it away",
    async (id) => {
      renderRail(<AppNavRail visibleDestinations={new Set([...codebaseRail, "agents"])} />);
      const item = screen.getByTestId(`app-nav-rail-item-${id}`);
      act(() => item.focus());
      const hint = await screen.findByTestId(`app-nav-rail-hint-${id}`);
      expect(hint).toHaveTextContent(koMessages.navRail.hints[id]);
      expect(hint.textContent).not.toBe(item.textContent);
      fireEvent.keyDown(document.activeElement ?? item, { key: "Escape" });
      expect(screen.queryByTestId(`app-nav-rail-hint-${id}`)).toBeNull();
    },
  );
});

describe("the Needs input count on its own tile", () => {
  const codebaseRail = railDestinationsForVaultShape({ map: true, wiki: false, organization: false });

  it("counts every waiting row on the Needs input tile, and none on Agents, Review or Harness", () => {
    mocks.pathname = "/topology";
    renderRail(<AppNavRail visibleDestinations={codebaseRail} forYouCount={2} />, "en", enMessages as typeof koMessages);
    expect(screen.getByTestId("app-nav-rail-badge-forYou")).toHaveTextContent(/^2$/);
    expect(screen.getByTestId("app-nav-rail-item-forYou")).toHaveAccessibleName("Needs input, 2 need input");
    expect(screen.queryByTestId("app-nav-rail-badge-workStatus")).toBeNull();
    expect(screen.queryByTestId("app-nav-rail-badge-changes")).toBeNull();
    expect(screen.queryByTestId("app-nav-rail-badge-architecture")).toBeNull();
  });

  it("draws no count when nothing waits", () => {
    renderRail(<AppNavRail visibleDestinations={codebaseRail} forYouCount={0} />);
    expect(screen.queryByTestId("app-nav-rail-badge-forYou")).toBeNull();
  });

  it("puts a finished install's notice on Harness where the codebase rail has no setup Agents tile", () => {
    renderRail(<AppNavRail visibleDestinations={codebaseRail} agentsNoticeCount={1} />);
    expect(screen.getByTestId("app-nav-rail-badge-architecture")).toHaveTextContent(/^1$/);
    // The badge leads to Setup, the one Harness tab that clears it.
    expect(screen.getByTestId("app-nav-rail-item-architecture").getAttribute("href")).toContain("view=setup");
    cleanup();
    renderRail(<AppNavRail visibleDestinations={new Set(["library", "agents", "git"])} agentsNoticeCount={1} />);
    expect(screen.getByTestId("app-nav-rail-badge-agents")).toHaveTextContent(/^1$/);
  });
});

describe("Git destination preservation", () => {
  it("keeps Git beside the additive Architecture destination", () => {
    renderRail();
    expect(screen.getByTestId("app-nav-rail-item-architecture")).toBeInTheDocument();
    expect(screen.getByTestId("app-nav-rail-item-git")).toBeInTheDocument();
  });

  it("shows the uncommitted-change badge only when there is something to record", () => {
    const { unmount } = renderRail(<AppNavRail gitDirtyCount={3} />);
    expect(screen.getByTestId("app-nav-rail-badge-git")).toHaveTextContent("3");
    unmount();

    renderRail(<AppNavRail gitDirtyCount={0} />);
    expect(screen.queryByTestId("app-nav-rail-badge-git")).not.toBeInTheDocument();
  });

  it("caps three-digit counts at 9+ to protect tile geometry", () => {
    renderRail(<AppNavRail gitDirtyCount={40} />);
    expect(screen.getByTestId("app-nav-rail-badge-git")).toHaveTextContent("9+");
  });

  it("shows the agent usage tile in the app once the agent reports, and never on the web", () => {
    act(() => agentUsage.record({ runtimeId: "claude-acp", name: null }, { sessionId: "s-1", context: { usedTokens: 1, windowTokens: 10 }, cost: null, limits: {} }));
    try {
      const web = renderRail();
      expect(screen.queryByTestId("agent-usage-tile")).not.toBeInTheDocument();
      web.unmount();
      (globalThis as { isTauri?: boolean }).isTauri = true;
      renderRail();
      expect(within(screen.getByTestId("app-nav-rail-utility-tier")).getByTestId("agent-usage-tile")).toBeInTheDocument();
    } finally {
      delete (globalThis as { isTauri?: boolean }).isTauri;
      act(() => agentUsage.reset());
    }
  });
});
