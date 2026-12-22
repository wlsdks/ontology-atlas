import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it } from "vitest";

import ko from "../../../../messages/ko.json";
import { View3dMenu } from "./View3dMenu";

/**
 * The map view choice is published as one coherent pair, and the always-rendered picker
 * must not swallow the app's Escape while it is closed.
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

  it("calls the developer and general words what Settings calls them", () => {
    mount();
    expect(screen.getByText(ko.settingsScreen.viewModeLabel)).toBeVisible();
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
