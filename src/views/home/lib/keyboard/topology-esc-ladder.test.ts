import { describe, expect, it } from "vitest";
import {
  resolveTopologyEscLadderAction,
  type TopologyEscLadderInput,
} from "./topology-esc-ladder";

const BASE: TopologyEscLadderInput = {
  selectedRelationActive: false,
  hasSelection: false,
  hasLocalGraphRoot: false,
};

describe("resolveTopologyEscLadderAction", () => {
  it("lets the chosen concept and its panel go together, before the local graph", () => {
    expect(resolveTopologyEscLadderAction({ ...BASE, hasSelection: true, hasLocalGraphRoot: true })).toBe("deselect");
  });

  it("closes one layer a press above the selection: conversation, area, line, relation, path, then the concept", () => {
    const layers = [["workbenchOpen", "close-workbench"], ["realmActive", "close-realm"], ["selectedEdgeActive", "close-edge-popover"], ["selectedRelationActive", "close-relation-lens"], ["pathActive", "close-path"], ["hasSelection", "deselect"]] as const;
    const open: TopologyEscLadderInput = { ...BASE, workbenchOpen: true, realmActive: true, selectedEdgeActive: true, selectedRelationActive: true, pathActive: true, hasSelection: true };
    const presses = layers.map(([layer]) => {
      const action = resolveTopologyEscLadderAction(open);
      open[layer] = false;
      return action;
    });
    expect(presses).toEqual(layers.map(([, action]) => action));
    expect(resolveTopologyEscLadderAction(open)).toBe("none");
  });

  it("pops one level of the local-graph breadcrumb when nothing else is open", () => {
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        hasLocalGraphRoot: true,
      }),
    ).toBe("pop-local-graph");
  });
});
