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
  it('cancels an entering workbench without leaving its realm or clearing its relation', () => {
    expect(resolveTopologyEscLadderAction({ ...BASE, workbenchOpen: true,
      realmActive: true, selectedEdgeActive: true, hasSelection: true })).toBe('close-workbench');
  });

  it("returns none when nothing is open", () => {
    expect(resolveTopologyEscLadderAction(BASE)).toBe("none");
  });

  it("S4: closes the realm first, above every other tier", () => {
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        realmActive: true,
        selectedRelationActive: true,
        hasSelection: true,
      }),
    ).toBe("close-realm");
  });

  it("S4: when not in a realm the ladder is unchanged (no regression)", () => {
    expect(resolveTopologyEscLadderAction({ ...BASE, realmActive: false, hasSelection: true })).toBe("deselect");
  });

  it("R-1: closes the edge popover right after the realm, above every other tier", () => {
    // The edge popover (role=dialog) must close on Escape, or focus falls to <body>.
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        selectedEdgeActive: true,
        selectedRelationActive: true,
        hasSelection: true,
      }),
    ).toBe("close-edge-popover");
  });

  it("R-1: the realm still wins over an open edge popover (realm is the top rung)", () => {
    expect(
      resolveTopologyEscLadderAction({ ...BASE, realmActive: true, selectedEdgeActive: true }),
    ).toBe("close-realm");
  });

  it("closes the relation lens before deselecting", () => {
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        selectedRelationActive: true,
        hasSelection: true,
        hasLocalGraphRoot: true,
      }),
    ).toBe("close-relation-lens");
  });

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

  it("resolves one step at a time — closing a tier reveals the next on a later call", () => {
    const step1 = resolveTopologyEscLadderAction({
      ...BASE,
      hasSelection: true,
    });
    expect(step1).toBe("deselect");

    const step2 = resolveTopologyEscLadderAction({
      ...BASE,
      hasLocalGraphRoot: true,
    });
    expect(step2).toBe("pop-local-graph");
  });
});
