import { useState, type ComponentProps, type ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../messages/en.json";
import { agentUsage } from "@/entities/agent-usage";
import type { FolderProject } from "@/entities/docs-vault";
import { VaultSwitchChip } from "@/features/vault-switch";
import { TaxonomyProvider } from "@/features/taxonomy";
import { GlobalSearch } from "@/widgets/global-search/ui/GlobalSearch";
import { AgentUsageTile } from "@/widgets/app-nav-rail/ui/AgentUsageTile";
import { ProjectDrawer } from "@/widgets/project-drawer";
import { SavedConstellationsControl } from "@/widgets/saved-constellations";
import { ShortcutSheet } from "@/widgets/shortcut-sheet";
import { Dialog } from "@/shared/ui/surfaces/dialog";
import { FixedLocalVault, type FixedVault } from "@/tests/helpers/fixed-local-vault";
import { waitFor } from "@/tests/helpers/wait-for";
import { useTopologyKeyboard } from "./use-topology-keyboard";

vi.mock("@/shared/lib/navigation/use-committed-address", () => ({
  useCommittedAddress: () => ({ pathname: "/topology", searchString: "" }),
  useCommittedSearchText: () => undefined,
}));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

const concept = { uid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", mergedUids: [], mapId: "domain:orders", lastKnownPath: "domains/orders.md", label: "Orders", kind: "domain" } as const;

type SetsStore = NonNullable<ComponentProps<typeof SavedConstellationsControl>["store"]>;
const noSetsYet = { status: "ready", constellations: [], error: null, reload: vi.fn(), saveConstellation: vi.fn(), deleteConstellation: vi.fn() } as unknown as SetsStore;

/** What the map's own Escape did: the surfaces in front of it are real, and so is its listener. */
const map = { deselect: vi.fn(), leaveRealm: vi.fn(), route: vi.fn() };

type KeyboardOptions = Parameters<typeof useTopologyKeyboard>[0];

function TheMap({ realm = null, analysisMode = "overview", children }: { realm?: string | null; analysisMode?: "overview" | "path"; children: ReactNode }) {
  const ref = { current: false };
  useTopologyKeyboard({
    setOntologySearchOpen: vi.fn(), setShortcutsOpen: vi.fn(), setDocsDrawerOpen: vi.fn(),
    analysisMode, localGraphRoot: null, setLocalGraphStack: vi.fn(), setRouteState: map.route, noFolderSettled: false, requestVaultOpen: vi.fn(),
    topologyAgentOrchestration: { agentDockOpen: false, closeVaultAgent: vi.fn() },
    homeWorkbenchController: { acpDockFrameOpenRef: ref },
    topologyExplorationLenses: { routedConstellation: null, setActiveConstellation: vi.fn() },
    topologyRouteControls: { handleExitRealm: map.leaveRealm },
    topologyCanvasFocus: {
      contextMenuNode: null, fullDetailOpen: false, selectedRelationActive: false, closeContextMenu: vi.fn(), setFullDetailSlug: vi.fn(),
      setSelectedRelationActive: vi.fn(),
    },
    topologyAuthoring: {
      setSelectedEdge: vi.fn(), closeCreateNode: vi.fn(), selectedEdge: null, createNodeOpen: false, acpTurnActivityFrame: null,
      canCreateNode: true, undoLastManualWrite: vi.fn(),
    },
    topologyNavigationActions: { handleClose: map.deselect, handleSelect: vi.fn() },
    topologyGraphProjection: { ontologyMapGraph: null, canvasSelectedSlug: "domain:orders", resolvedRealmSlug: realm },
  } as unknown as KeyboardOptions);
  return (
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      {children}
    </IntlProvider>
  );
}

/** A surface opened by a press after the map is up, as a person opens it, so the map's listener is the older one. */
function OpenedLater({ children }: { children: (open: boolean, onClose: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <FixedLocalVault vault={{ status: "idle", manifest: null } as unknown as FixedVault}>
      <button type="button" onClick={() => setOpen(true)}>Opener</button>
      {children(open, () => setOpen(false))}
    </FixedLocalVault>
  );
}

function pressOpener() {
  const opener = screen.getByRole("button", { name: "Opener" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

/** Escape as the browser sends it: from whatever holds the keyboard. */
const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

const untouchedMap = () => {
  expect(map.deselect).not.toHaveBeenCalled();
  expect(map.leaveRealm).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.values(map).forEach((spy) => spy.mockReset());
  act(() => agentUsage.reset());
});

describe("one Escape on the map closes the innermost open surface alone", () => {
  it("lets the map's own chosen concept go when nothing is open in front of it", () => {
    render(<TheMap>{null}</TheMap>);
    pressEscape();
    expect(map.deselect).toHaveBeenCalledTimes(1);
  });

  it("leaves the path view and keeps the concept it started from", () => {
    render(<TheMap analysisMode="path">{null}</TheMap>);
    pressEscape();
    untouchedMap();
    const shown = { analysisMode: "path", pathSourceSlug: "domain:orders", pathTargetSlug: null, selectedSlug: "domain:orders" };
    expect(map.route.mock.lastCall![0](shown)).toEqual({ ...shown, analysisMode: "overview", pathSourceSlug: null });
  });

  it("closes the folder switcher and keeps the chosen concept", () => {
    const vault = {
      example: false, status: "loaded", handle: { kind: "directory", name: "shop" }, manifest: { docs: [] }, recentVaults: [],
      open: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn(),
    } as unknown as FixedVault;
    render(<TheMap><FixedLocalVault vault={vault}><VaultSwitchChip place="map" /></FixedLocalVault></TheMap>);
    const chip = screen.getByTestId("vault-switch-chip");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "true");
    pressEscape();
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(chip).toHaveFocus();
    untouchedMap();
  });

  it("⌘O over the example opens the folder chooser, and over a folder its switcher", () => {
    const openFolder = vi.fn();
    const example = {
      example: true, status: "loaded", handle: null, manifest: { docs: [] }, recentVaults: [],
      open: openFolder, openRecent: vi.fn(), forgetRecent: vi.fn(), close: vi.fn(),
    };
    const over = (vault: object) => <TheMap><FixedLocalVault vault={vault as FixedVault}><VaultSwitchChip place="map" /></FixedLocalVault></TheMap>;
    const pressOpen = () => fireEvent.keyDown(document.body, { key: "o", code: "KeyO", metaKey: true });
    const { unmount } = render(over(example));
    pressOpen();
    expect(openFolder).toHaveBeenCalledTimes(1);
    unmount();
    render(over({ ...example, example: false, handle: { kind: "directory", name: "shop" } }));
    pressOpen();
    expect(screen.getByTestId("vault-switch-chip")).toHaveAttribute("aria-expanded", "true");
    expect(openFolder).toHaveBeenCalledTimes(1);
  });

  it("closes the agent usage popover and keeps the chosen concept", () => {
    act(() => agentUsage.record({ runtimeId: "codex-acp", name: null }, { sessionId: "s", context: { usedTokens: 1, windowTokens: 2 }, cost: null, limits: {} }, Date.UTC(2026, 10, 24)));
    render(<TheMap><AgentUsageTile /></TheMap>);
    const tile = screen.getByTestId("agent-usage-tile");
    fireEvent.click(tile);
    expect(tile).toHaveAttribute("aria-expanded", "true");
    pressEscape();
    expect(tile).toHaveAttribute("aria-expanded", "false");
    untouchedMap();
  });

  it("closes the shortcut sheet and keeps the part of the map being viewed", async () => {
    render(<TheMap realm="domain:orders"><OpenedLater>{(open, onClose) => <ShortcutSheet open={open} onClose={onClose} />}</OpenedLater></TheMap>);
    const opener = pressOpener();
    expect(screen.getByTestId("shortcut-sheet-close")).toHaveFocus();
    pressEscape();
    await waitFor(() => expect(screen.queryByTestId("shortcut-sheet-close")).toBeNull());
    untouchedMap();
    expect(opener).toHaveFocus();
  });

  it("closes full detail and keeps the part of the map being viewed", async () => {
    render(
      <TheMap realm="domain:orders">
        <OpenedLater>{(open, onClose) => <Dialog open={open} onClose={onClose} aria-label="Details"><button type="button">Ask</button></Dialog>}</OpenedLater>
      </TheMap>,
    );
    const opener = pressOpener();
    expect(screen.getByRole("button", { name: "Ask" })).toHaveFocus();
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    untouchedMap();
    expect(opener).toHaveFocus();
  });

  it("closes the concept sets list, keeps the chosen concept and hands the keyboard back", () => {
    function Sets() {
      const [listOpen, setListOpen] = useState(false);
      const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
      return (
        <>
          <button type="button" ref={setAnchor} onClick={() => setListOpen(true)}>View</button>
          <SavedConstellationsControl
            handle={null} candidates={[concept]} selectedSlug={null} onFocus={vi.fn()} onClear={vi.fn()} onPrepare={vi.fn()}
            listOpen={listOpen} onListOpenChange={setListOpen} anchorRef={{ current: anchor }} store={noSetsYet}
          />
        </>
      );
    }
    render(<TheMap><Sets /></TheMap>);
    const view = screen.getByRole("button", { name: "View" });
    view.focus();
    fireEvent.click(view);
    const list = screen.getByTestId("saved-constellations-list");
    act(() => screen.getByTestId("saved-constellations-create").focus());
    expect(list).toContainElement(document.activeElement as HTMLElement);
    pressEscape();
    expect(view).toHaveFocus();
    untouchedMap();
  });

  it("closes search and keeps the project panel behind it", async () => {
    const closeDrawer = vi.fn();
    const project = {
      slug: "storefront", noteSlug: "projects/storefront", name: "Storefront", category: "service", status: "active", description: "", tags: [], stack: [], links: [],
      dependencies: [], screenshots: [], createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01"),
    } as unknown as FolderProject;
    function ProjectWithSearch() {
      const [open, setOpen] = useState(false);
      return (
        <FixedLocalVault vault={{ status: "idle", manifest: null } as unknown as FixedVault}>
          <TaxonomyProvider>
            <ProjectDrawer project={project} allProjects={[project]} impactMode="none" onChangeImpactMode={vi.fn()} onClose={closeDrawer} onSelectProject={vi.fn()} />
            <button type="button" onClick={() => setOpen(true)}>Search</button>
            <GlobalSearch open={open} onOpenChange={setOpen} nodes={[]} onSelectNode={vi.fn()} />
          </TaxonomyProvider>
        </FixedLocalVault>
      );
    }
    render(<TheMap><ProjectWithSearch /></TheMap>);
    expect(screen.getByTestId("project-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Search"));
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
    pressEscape();
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    expect(closeDrawer).not.toHaveBeenCalled();
    untouchedMap();
  });
});
