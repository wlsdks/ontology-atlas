import { fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ko from "../../../../messages/ko.json";
import { bindAudienceFolder, readAudiencePlain } from "@/shared/lib/preferences/audience-preference";
import { View3dMenu } from "./View3dMenu";

/**
 * The view picker's position, count and wording: a picker nobody finds leaves no wrong
 * value in the code (ledger (84)), so only the rendered result can catch it.
 */
function mount() {
  return render(
    <IntlProvider locale="ko" messages={ko}>
      <View3dMenu open onClose={() => {}} />
    </IntlProvider>,
  );
}

function mountClosed(onClose: () => void) {
  return render(
    <IntlProvider locale="ko" messages={ko}>
      <View3dMenu open={false} onClose={onClose} />
    </IntlProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("View3dMenu growth replay row", () => {
  // Replay redraws a concept's appear ramp, which only Flat and the 3D tree draw.
  // Each view opens from its stored choice, since Hex and the 3D tree are no longer offered.
  it.each([
    ["flat", {}, true],
    ["neural", { view3d: "on", "map-arrangement": "coupling" }, false],
    ["hex", { "hex-board": "on" }, false],
    ["3d", { view3d: "on", "map-arrangement": "strata" }, true],
  ] as const)("on %s, stored as %o, the replay row is enabled: %s", (view, stored, available) => {
    for (const [key, value] of Object.entries(stored)) window.localStorage.setItem(`atlas.appearance.${key}`, value);
    render(
      <IntlProvider locale="ko" messages={ko}>
        <View3dMenu open onClose={() => {}} actions={{ onRelayout: () => {}, onReplayGrowth: () => {} }} />
      </IntlProvider>,
    );
    expect(screen.getByTestId(`topology-view-3d-choice-${view}`)).toHaveAttribute("aria-checked", "true");
    const row = screen.getByTestId("topology-replay-growth");
    if (available) {
      expect(row).toBeEnabled();
      expect(row).toHaveTextContent(ko.searchWidgets.hint.replayHint);
    } else {
      expect(row).toBeDisabled();
      expect(row).toHaveTextContent(ko.searchWidgets.hint.replayUnavailableHint);
    }
  });
});

describe("View3dMenu words", () => {
  afterEach(() => {
    bindAudienceFolder(null);
  });

  function wordsGroup() {
    return screen.getByRole("radiogroup", { name: ko.settingsScreen.viewModeLabel });
  }

  it("lists Developer then General under Words, Developer checked by default", () => {
    mount();
    expect(screen.getByText(ko.searchWidgets.hint.viewMenuWords)).toBeInTheDocument();
    const rows = within(wordsGroup()).getAllByRole("radio");
    expect(rows.map((row) => row.textContent)).toEqual([ko.settingsScreen.viewModeDev, ko.settingsScreen.viewModePlain]);
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  });

  it("writes General for the open folder only, and closes on the press", () => {
    let closedWithFocus: boolean | null = null;
    bindAudienceFolder("/Users/me/shop");
    render(
      <IntlProvider locale="ko" messages={ko}>
        <View3dMenu open onClose={(returnFocus) => { closedWithFocus = returnFocus; }} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("topology-view-menu-words-general"));
    expect(readAudiencePlain()).toBe(true);
    expect(closedWithFocus).toBe(true);
    bindAudienceFolder("/Users/me/engine");
    expect(readAudiencePlain()).toBe(false);
  });

  it("keeps the shape's checked row as the one focused on open", () => {
    mount();
    expect(screen.getByTestId("topology-view-3d-choice-flat")).toHaveFocus();
  });
});

describe("View3dMenu leaving the map's frame", () => {
  /**
   * A row's command reframes the map in the effect after the press, the same commit the menu
   * starts its exit fade in: the camera's obstacle measure must already pass over the menu.
   */
  function MenuRunningRelayout({ onFrame }: { onFrame: (menu: Element | null) => void }) {
    const [open, setOpen] = useState(true);
    const [relayouts, setRelayouts] = useState(0);
    useEffect(() => {
      if (relayouts > 0) onFrame(document.querySelector('[data-testid="topology-view-3d-menu"]'));
    }, [onFrame, relayouts]);
    return (
      <IntlProvider locale="ko" messages={ko}>
        <View3dMenu open={open} onClose={() => setOpen(false)} actions={{ onRelayout: () => setRelayouts((n) => n + 1) }} />
      </IntlProvider>
    );
  }

  it("frames auto-arrange without the closing menu, which an open menu still counts in", () => {
    let framed: Element | null = null;
    render(<MenuRunningRelayout onFrame={(menu) => { framed = menu; }} />);
    const camerasSkip = (menu: Element) => menu.closest('[data-topology-camera-obstacle="none"]') !== null;
    expect(camerasSkip(screen.getByTestId("topology-view-3d-menu"))).toBe(false);
    fireEvent.click(screen.getByTestId("topology-auto-arrange"));
    expect(framed, "the menu is still fading out when the fit measures").not.toBeNull();
    expect(framed!).toHaveAttribute("data-state", "closed");
    expect(camerasSkip(framed!)).toBe(true);
  });
});

describe("View3dMenu Recent lens", () => {
  it("lists the lens at every width under its own name, pressed while on", () => {
    render(
      <IntlProvider locale="ko" messages={ko}>
        <View3dMenu
          open
          onClose={() => {}}
          actions={{ onRelayout: () => {}, recentChanges: { pressed: true, disabled: false, onToggle: () => {} } }}
        />
      </IntlProvider>,
    );
    const row = screen.getByTestId("topology-view-menu-recent");
    expect(row).toHaveTextContent(ko.searchWidgets.hint.viewMenuRecent);
    expect(row).toHaveAttribute("aria-pressed", "true");
    expect(row.closest("[class*='min-[1200px]:hidden']")).toBeNull();
  });
});

describe("View3dMenu view picker", () => {
  it("names the radiogroup as the map view picker", () => {
    mount();
    expect(screen.getAllByRole("radiogroup")[0]).toHaveAccessibleName("지도 보기");
  });

  function shapeRows() {
    return within(screen.getByRole("radiogroup", { name: "지도 보기" })).getAllByRole("radio");
  }

  function rowIds() {
    return shapeRows().map((row) => row.getAttribute("data-testid"));
  }

  function checkedIds() {
    return shapeRows()
      .filter((row) => row.getAttribute("aria-checked") === "true")
      .map((row) => row.getAttribute("data-testid"));
  }

  it("offers flat and neural only, in that order, with flat checked", () => {
    mount();
    expect(rowIds()).toEqual(["flat", "neural"].map((view) => `topology-view-3d-choice-${view}`));
    expect(checkedIds()).toEqual(["topology-view-3d-choice-flat"]);
  });

  // A Strata arrangement from an older build must still leave one row checked: 3D.
  it("lists the 3D tree, checked, while a stored choice keeps it current", () => {
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "strata");
    mount();
    expect(rowIds()).toEqual(["flat", "3d", "neural"].map((view) => `topology-view-3d-choice-${view}`));
    expect(checkedIds()).toEqual(["topology-view-3d-choice-3d"]);
  });

  it("keeps the hex row while the menu stays open after arrowing away, and drops it on the next open", () => {
    window.localStorage.setItem("atlas.appearance.hex-board", "on");
    const view = (open: boolean) => (
      <IntlProvider locale="ko" messages={ko}>
        <View3dMenu open={open} onClose={() => {}} />
      </IntlProvider>
    );
    const { rerender } = render(view(true));
    expect(rowIds()).toEqual(["flat", "hex", "neural"].map((choice) => `topology-view-3d-choice-${choice}`));
    fireEvent.keyDown(screen.getByTestId("topology-view-3d-choice-hex"), { key: "ArrowDown" });
    expect(checkedIds()).toEqual(["topology-view-3d-choice-neural"]);
    expect(screen.getByTestId("topology-view-3d-choice-neural")).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("topology-view-3d-choice-neural"), { key: "ArrowUp" });
    expect(checkedIds()).toEqual(["topology-view-3d-choice-hex"]);
    fireEvent.keyDown(screen.getByTestId("topology-view-3d-choice-hex"), { key: "ArrowDown" });

    rerender(view(false));
    rerender(view(true));
    expect(rowIds()).toEqual(["flat", "neural"].map((choice) => `topology-view-3d-choice-${choice}`));
  });

  it("names the Neural row with the label its coupling arrangement had", () => {
    mount();
    expect(screen.getByTestId("topology-view-3d-choice-neural")).toHaveTextContent("뉴런");
  });

  it("gives every row a hint line under its title", () => {
    mount();
    for (const row of shapeRows()) {
      // Title plus hint, two lines. One line means the hint is missing.
      expect(row.querySelectorAll("span").length).toBeGreaterThanOrEqual(2);
    }
  });

  it("moves from flat to neural on ArrowDown, with one tab stop", () => {
    mount();
    fireEvent.keyDown(screen.getByTestId("topology-view-3d-choice-flat"), { key: "ArrowDown" });
    expect(screen.getByTestId("topology-view-3d-choice-neural")).toHaveAttribute("aria-checked", "true");
    expect(shapeRows().map((row) => row.tabIndex)).toEqual([-1, 0]);
  });

  it("checks flat by default, since 3D is opt-in", () => {
    mount();
    expect(screen.getByTestId("topology-view-3d-choice-flat")).toHaveAttribute("aria-checked", "true");
  });

  it("publishes one coherent map choice instead of exposing intermediate flag combinations", () => {
    mount();
    const observed: Array<Array<string | null>> = [];
    const read = () => observed.push(["hex-board", "view3d"].map((key) => window.localStorage.getItem(`atlas.appearance.${key}`)));
    window.addEventListener("ontology-atlas:appearance-preference-change", read);
    try {
      fireEvent.click(screen.getByTestId("topology-view-3d-choice-neural"));
      expect(observed).toEqual([["off", "on"]]);
    } finally {
      window.removeEventListener("ontology-atlas:appearance-preference-change", read);
    }
  });

  it("turns 3D off from the same list when flat is picked", () => {
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    mount();
    fireEvent.click(screen.getByTestId("topology-view-3d-choice-flat"));
    expect(window.localStorage.getItem("atlas.appearance.view3d")).toBe("off");
  });

  /**
   * The picker is always rendered, so an unguarded listener would swallow Escape app-wide.
   * Both counts matter: without the propagation count, skipping `onClose` while still
   * swallowing would pass.
   */
  it("lets document Escape through while closed, so app-wide Escape keeps working", () => {
    let closed = 0;
    mountClosed(() => {
      closed += 1;
    });

    let reachedDocument = 0;
    const spy = () => {
      reachedDocument += 1;
    };
    document.addEventListener("keydown", spy);
    fireEvent.keyDown(document, { key: "Escape" });
    document.removeEventListener("keydown", spy);

    expect(closed, "onClose ran while the picker was closed").toBe(0);
    expect(reachedDocument, "the picker swallowed Escape before it reached the document").toBe(1);
  });
});
