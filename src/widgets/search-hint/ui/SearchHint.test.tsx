import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import { SearchHint } from "./SearchHint";

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("SearchHint", () => {
  it("offers no map tools while the map has no concept", () => {
    render(<SearchHint onOpenSearch={vi.fn()} onRelayout={vi.fn()} mapHasNoConcepts />);
    expect(screen.queryByTestId("topology-concept-search")).toBeNull();
    expect(screen.queryByTestId("topology-view-3d")).toBeNull();
  });

  it("lists Recent changes in the View menu at every width, and marks View while it is on", () => {
    const onToggle = vi.fn();
    render(
      <SearchHint
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
        viewMenu={{ recentChanges: { pressed: true, disabled: false, onToggle } }}
      />,
    );
    expect(screen.getByTestId("topology-view-recent-mark").className).not.toMatch(/min-\[\d+px\]:hidden/);
    fireEvent.click(screen.getByTestId("topology-view-3d"));
    const row = screen.getByTestId("topology-view-menu-recent");
    expect(row).toHaveAttribute("aria-pressed", "true");
    expect(row.closest("[class*='min-[1200px]:hidden']")).toBeNull();
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("topology-view-3d")).toHaveAttribute("aria-expanded", "false");
  });

  it("draws identity, find and draw as one named command bar", () => {
    render(
      <SearchHint
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
        folderSegment={<button type="button">vault</button>}
        recentSegment={<button type="button" data-testid="recent">Recent</button>}
      />,
    );
    const bar = screen.getByRole("group", { name: "Map tools" });
    expect(bar).toHaveAttribute("data-testid", "map-command-bar");
    expect(bar).toHaveAttribute("data-chrome-group", "identity-find-draw");
    for (const id of ["topology-folder-chip", "topology-concept-search", "topology-view-3d", "recent"]) {
      expect(bar).toContainElement(screen.getByTestId(id));
    }
    // Segments share the bar's one border; none draws its own.
    expect(screen.getByTestId("topology-concept-search")).toHaveAttribute("data-chrome-segment");
  });

  it("names the map-view picker and describes the current map view in its tooltip", async () => {
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");

    render(<SearchHint onOpenSearch={vi.fn()} onRelayout={vi.fn()} />);

    const picker = screen.getByTestId("topology-view-3d");
    expect(picker).toHaveAccessibleName("Map view: Neural");
    fireEvent.focus(picker);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Choose a map view. Current: Neural.");
    // With Neural on, the chip names the view: the indigo tint alone cannot
    // say which view this is once the labels fade and the choice survives a reload.
    expect(picker).toHaveTextContent("Neural");
    expect(picker).toHaveAttribute("data-map-view", "neural");
  });

  it("hands focus back to the map-view chip without its tooltip, which would take the map's next Escape", async () => {
    render(<SearchHint onOpenSearch={vi.fn()} onRelayout={vi.fn()} />);
    const chip = screen.getByTestId("topology-view-3d");

    fireEvent.click(chip);
    fireEvent.keyDown(await screen.findByTestId("topology-view-3d-choice-flat"), { key: "Escape" });
    expect(chip).toHaveFocus();
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(chip);
    fireEvent.click(await screen.findByTestId("topology-view-3d-choice-neural"));
    expect(chip).toHaveFocus();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows the current flat view rather than a 3D-only label", () => {
    render(<SearchHint onOpenSearch={vi.fn()} onRelayout={vi.fn()} />);
    const picker = screen.getByTestId("topology-view-3d");
    expect(picker).toHaveAccessibleName("Map view: Flat");
    expect(picker).toHaveTextContent("Flat");
  });

  it("opens search from its segment and auto-arranges from the View menu", () => {
    const onOpenSearch = vi.fn();
    const onRelayout = vi.fn();

    render(<SearchHint onOpenSearch={onOpenSearch} onRelayout={onRelayout} />);

    fireEvent.click(screen.getByTestId("topology-concept-search"));
    expect(onOpenSearch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("topology-view-3d"));
    fireEvent.click(screen.getByTestId("topology-auto-arrange"));
    expect(onRelayout).toHaveBeenCalledTimes(1);
  });

  it("offers one visible global expand/collapse action and reports the requested state", () => {
    const onToggleExpandAll = vi.fn();
    const { rerender } = render(
      <SearchHint
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
        onToggleExpandAll={onToggleExpandAll}
        allExpanded={false}
      />,
    );
    const action = screen.getByTestId("topology-expand-all");
    expect(action).toHaveAttribute("aria-pressed", "false");
    expect(action).toHaveAccessibleName(/Expand all/);
    fireEvent.click(action);
    expect(onToggleExpandAll).toHaveBeenCalledTimes(1);

    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <SearchHint
          onOpenSearch={vi.fn()}
          onRelayout={vi.fn()}
          onToggleExpandAll={onToggleExpandAll}
          allExpanded
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("topology-expand-all")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("topology-expand-all")).toHaveAccessibleName(/Collapse all/);
  });

  it("can suppress the focus lane below xl while keeping wide-screen utility access", () => {
    // At 1024px the right two-row lane and detail panel overlapped, widening the downgrade zone to xl.
    render(
      <SearchHint
        density="compact-focus"
        phoneFocusSuppressed
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
      />,
    );

    const lane = screen.getByTestId("topology-search-action-lane");
    expect(lane).toHaveAttribute(
      "data-phone-focus-utility-contract",
      "hidden-below-xl-while-node-popover-owns-focus",
    );
    expect(lane).toHaveClass("hidden");
    expect(lane).toHaveClass("xl:block");
  });

  it("lets the stricter focus suppression win when both suppressions are active", () => {
    render(
      <SearchHint
        phoneFocusSuppressed
        phoneSheetSuppressed
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
      />,
    );

    const lane = screen.getByTestId("topology-search-action-lane");
    expect(lane).toHaveClass("hidden");
    expect(lane).toHaveClass("xl:block");
    expect(lane).not.toHaveClass("md:block");
  });

  it("takes its place from the toolbar instead of positioning itself", () => {
    // The toolbar that holds both lanes owns position; a self-centred lane runs into the
    // utility lane once the map narrows, so the lane only accepts a placement class.
    render(<SearchHint className="xl:ml-auto" onOpenSearch={vi.fn()} onRelayout={vi.fn()} />);
    const lane = screen.getByTestId("topology-search-action-lane");
    expect(lane).toHaveClass("xl:ml-auto");
    expect(lane).toHaveClass("min-w-0");
    expect(lane.className).not.toMatch(/\b(absolute|left-1\/2|-translate-x-1\/2|topology-ui-scale)\b/);
  });

  it("keeps status chips in a group that yields and tool tiles in one that does not", () => {
    render(
      <SearchHint
        onOpenSearch={vi.fn()}
        onRelayout={vi.fn()}
        pathChip={<div data-testid="path-slot">path</div>}
      />,
    );
    const group = screen.getByTestId("topology-status-chip-group");
    expect(group).toHaveClass("min-w-0");
    expect(group).toContainElement(screen.getByTestId("path-slot"));
    const tools = screen.getByTestId("topology-concept-search").parentElement!;
    expect(tools).toHaveClass("shrink-0");
  });

  it("draws no status group when there is no status chip", () => {
    render(<SearchHint onOpenSearch={vi.fn()} onRelayout={vi.fn()} />);
    expect(screen.queryByTestId("topology-status-chip-group")).toBeNull();
  });
});
