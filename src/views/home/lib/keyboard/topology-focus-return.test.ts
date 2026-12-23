import { afterEach, describe, expect, it } from "vitest";
import { restoreTopologyFocusAfterDatasheetClose, rowHoldingSelection } from "./topology-focus-return";

afterEach(() => {
  document.body.replaceChildren();
});

function addRow(id: string, { tabStop = false, holdsSelection = false } = {}) {
  const row = document.createElement("div");
  row.tabIndex = tabStop ? 0 : -1;
  row.dataset.indexRow = id;
  if (holdsSelection) row.dataset.holdsSelection = "true";
  document.body.append(row);
  return row;
}

function addControl(tag: "input" | "button", testId: string) {
  const control = document.createElement(tag);
  control.dataset.testid = testId;
  document.body.append(control);
  return control;
}

describe("restoreTopologyFocusAfterDatasheetClose", () => {
  it("returns focus to the matching visible INDEX row", () => {
    addRow("domain:first", { tabStop: true });
    const row = addRow("capability:audit-sample");

    expect(restoreTopologyFocusAfterDatasheetClose(["capability:audit-sample", null])).toBe("row");
    expect(document.activeElement).toBe(row);
  });

  it("goes to the closed row that holds the concept, not to the search field", () => {
    addControl("input", "topology-index-search");
    addRow("domain:first", { tabStop: true });
    const holder = addRow("domain:billing", { holdsSelection: true });

    expect(restoreTopologyFocusAfterDatasheetClose(["capability:folded", rowHoldingSelection()])).toBe("row");
    expect(document.activeElement).toBe(holder);
  });

  it("enters the list by its own Tab row when the concept is filtered out", () => {
    addControl("input", "topology-index-search");
    const entry = addRow("domain:first", { tabStop: true });
    addRow("domain:second");

    expect(restoreTopologyFocusAfterDatasheetClose(["capability:hidden", null])).toBe("row");
    expect(document.activeElement).toBe(entry);
  });

  it("keeps out of the search field when the list shows no row at all", () => {
    addControl("input", "topology-index-search");
    const fold = addControl("button", "topology-index-fold");

    expect(restoreTopologyFocusAfterDatasheetClose(["capability:hidden", null])).toBe("list");
    expect(document.activeElement).toBe(fold);
  });

  it("falls back to the collapsed INDEX tab when the panel is closed", () => {
    const tab = addControl("button", "topology-index-tab");

    expect(restoreTopologyFocusAfterDatasheetClose(["capability:canvas-selection", null])).toBe("tab");
    expect(document.activeElement).toBe(tab);
  });

  it("does nothing when no stable INDEX focus target exists", () => {
    expect(restoreTopologyFocusAfterDatasheetClose(["capability:missing", null])).toBe(null);
    expect(document.activeElement).toBe(document.body);
  });
});
