import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ko from "../../../../messages/ko.json";
import { View3dMenu, type ViewMenuActions } from "./View3dMenu";

/**
 * The map view choice is published as one coherent pair, and the always-rendered picker
 * must not swallow the app's Escape while it is closed.
 */
const menu = (actions?: ViewMenuActions) => (
  <IntlProvider locale="ko" messages={ko}>
    <View3dMenu open onClose={() => {}} actions={actions} />
  </IntlProvider>
);
const mount = () => render(menu());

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

describe("View3dMenu view picker", () => {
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

  it("offers the scopes tickets went beyond where the map has them, and says when they are shown", () => {
    const onToggle = vi.fn();
    const { rerender } = render(menu({ onRelayout: () => {} }));
    expect(screen.queryByTestId("topology-view-menu-outside")).toBeNull();
    rerender(menu({ onRelayout: () => {}, outside: { pressed: true, onToggle } }));
    const row = screen.getByRole("button", { name: ko.topology.outside.title });
    expect(row).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("offers eight rows with nothing saved, and a saved set by its name and count", () => {
    const actions: ViewMenuActions = {
      onRelayout: () => {},
      onManageConceptSets: () => {},
      onOpenDocuments: () => {},
      onOpenDomains: () => {},
      recentChanges: { days: 7, pressed: false, onToggle: () => {} },
    };
    const { rerender } = render(menu(actions));
    const names = () => [...screen.getAllByRole("radio"), ...screen.getAllByRole("button")].map((row) => row.getAttribute("aria-label") ?? row.textContent);
    expect(names()).toHaveLength(8);
    expect(names().slice(3)).toEqual(["최근 7일에 바뀐 것 밝게", "개념 묶음…", "다시 정렬", ko.topology.controls.documentsLabel, ko.navRail.projects]);
    rerender(menu({ ...actions, conceptSets: [{ id: "a", name: "결제", count: 14, countLabel: "개념 14개", onSelect: () => {} }] }));
    expect(screen.getByRole("button", { name: "결제, 개념 14개" })).toHaveTextContent("결제14");
  });

  it("cannot be asked to brighten a week in which nothing changed, and says why", () => {
    const onToggle = vi.fn();
    render(menu({ onRelayout: () => {}, recentChanges: { days: 7, pressed: false, onToggle, blockedReason: "없어요" } }));
    const row = screen.getByTestId("topology-view-menu-recent");
    fireEvent.click(row);
    expect(row).toHaveAttribute("title", "없어요");
    expect(onToggle).not.toHaveBeenCalled();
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
