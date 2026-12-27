import { type ReactNode, useState } from "react";
import { IntlProvider } from "use-intl";
import messages from "@/messages/en.json";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTopologyKeyboard } from "../../model/keyboard/use-topology-keyboard";
import { TopologyUtilityOverlays } from "./TopologyUtilityOverlays";

vi.mock("@/widgets/global-search", () => ({
  MountedGlobalSearch: ({ open, onSelectNode }: { open: boolean; onSelectNode: (node: { id: string }) => void }) =>
    open ? <button type="button" onClick={() => onSelectNode({ id: "domain:orders" })}>found Orders</button> : null,
}));
vi.mock("@/widgets/shortcut-sheet", () => ({ ShortcutSheet: ({ mapLines }: { mapLines?: ReactNode }) => <div data-testid="key-sheet">{mapLines}</div> }));
vi.mock("@/widgets/docs-quick-drawer", () => ({ DocsQuickDrawer: () => null }));

const closeCreateNode = vi.fn();
const handleSelect = vi.fn();
const setRouteState = vi.fn();

type KeyboardOptions = Parameters<typeof useTopologyKeyboard>[0];

/** The map's keys and its search, with a text field on the map and the create card open or not. */
function TheMap({ creating = false, agentAsks = false, view = { neural: false, hexBoard: false } }: { creating?: boolean; agentAsks?: boolean; view?: { neural: boolean; hexBoard: boolean } }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const topologyAuthoring = {
    setSelectedEdge: vi.fn(), closeCreateNode, selectedEdge: null, createNodeOpen: creating, canCreateNode: true, undoLastManualWrite: vi.fn(),
    talkTurnActivityFrame: agentAsks ? { activity: { state: "blocked" } } : null,
  };
  useTopologyKeyboard({
    setOntologySearchOpen: setSearchOpen, setShortcutsOpen: vi.fn(), setDocsDrawerOpen: vi.fn(),
    localGraphRoot: null, setLocalGraphStack: vi.fn(), setRouteState, noFolderSettled: false, requestVaultOpen: vi.fn(),
    topologyAgentOrchestration: { agentDockOpen: false, closeVaultAgent: vi.fn() },
    homeWorkbenchController: { talkDockFrameOpenRef: { current: false } },
    topologyExplorationLenses: { routedConstellation: null, setActiveConstellation: vi.fn() },
    topologyRouteControls: { handleExitRealm: vi.fn() },
    topologyCanvasFocus: { fullDetailOpen: false, selectedRelationActive: false, setSelectedRelationActive: vi.fn() },
    topologyAuthoring,
    topologyNavigationActions: { handleClose: vi.fn(), handleSelect },
    topologyGraphProjection: { ontologyMapGraph: null, canvasSelectedSlug: null, resolvedRealmSlug: null },
  } as unknown as KeyboardOptions);
  return (
    <IntlProvider locale="en" messages={messages} timeZone="UTC">
      <input aria-label="words" defaultValue="half a na" />
      <TopologyUtilityOverlays
        concepts={[]}
        onAskAgent={vi.fn()}
        ontologySearchOpen={searchOpen} setOntologySearchOpen={setSearchOpen}
        shortcutsOpen={false} setShortcutsOpen={vi.fn()} docsDrawerOpen={false} setDocsDrawerOpen={vi.fn()}
        topologyPreferences={view}
        topologyRouteControls={{ selectedProject: null } as never}
        topologyNavigationActions={{ handleSelect }}
        topologyAuthoring={topologyAuthoring}
      />
    </IntlProvider>
  );
}

const pressInField = (init: KeyboardEventInit) => fireEvent.keyDown(screen.getByLabelText("words"), init);
const SEARCH_KEY = { key: "k", code: "KeyK", metaKey: true };

afterEach(() => vi.clearAllMocks());

describe("Cmd+K on the map from a text field", () => {
  it("opens the search and leaves the field's words", async () => {
    render(<TheMap />);
    pressInField(SEARCH_KEY);
    expect(await screen.findByText("found Orders")).toBeInTheDocument();
    expect(screen.getByLabelText("words")).toHaveValue("half a na");
  });

  it("opens over the create card, which steps aside for the concept found", async () => {
    render(<TheMap creating />);
    pressInField(SEARCH_KEY);
    const found = await screen.findByText("found Orders");
    expect(closeCreateNode).not.toHaveBeenCalled();
    fireEvent.click(found);
    expect(closeCreateNode).toHaveBeenCalledTimes(1);
    expect(handleSelect).toHaveBeenCalledWith("domain:orders", { exitPath: "when-complete" });
  });

  it("covers no question an agent is waiting on, and leaves the letter keys to the field", () => {
    render(<TheMap agentAsks />);
    pressInField(SEARCH_KEY);
    pressInField({ key: "n", code: "KeyN" });
    expect(screen.queryByText("found Orders")).toBeNull();
    expect(setRouteState).not.toHaveBeenCalled();
  });
});

describe("the key sheet's line samples", () => {
  const drawn = async (view: { neural: boolean; hexBoard: boolean }) => {
    render(<TheMap view={view} />);
    return (await screen.findByTestId("key-sheet")).firstElementChild;
  };

  it("are the open view's own, and none where the view draws no line", async () => {
    expect(await drawn({ neural: true, hexBoard: false })).toHaveAttribute("data-map-line-key", "neural");
    cleanup();
    const flat = await drawn({ neural: false, hexBoard: false });
    expect(flat).toHaveAttribute("data-map-line-key", "flat");
    expect(flat).toHaveTextContent("Depends on");
    cleanup();
    expect(await drawn({ neural: false, hexBoard: true })).toBeNull();
  });
});
