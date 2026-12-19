import { describe, expect, it } from "vitest";
import {
  resolveTopologyEscLadderAction,
  type TopologyEscLadderInput,
} from "./topology-esc-ladder";

const BASE: TopologyEscLadderInput = {
  selectedRelationActive: false,
  hasSelection: false,
  nodePopoverOpen: false,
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
        nodePopoverOpen: true,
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
        nodePopoverOpen: true,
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

  it("M-7: closes the node popover (keeping ego focus) before deselecting when the popover is open", () => {
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        hasSelection: true,
        nodePopoverOpen: true,
        hasLocalGraphRoot: true,
      }),
    ).toBe("close-node-popover");
  });

  it("M-7: Escape#1 closes the popover, Escape#2 (popover now dismissed) deselects — two rungs, not one", () => {
    // Step 1: node clicked — popover + ego focus both up. First Escape closes
    // only the popover.
    const step1 = resolveTopologyEscLadderAction({
      ...BASE,
      hasSelection: true,
      nodePopoverOpen: true,
    });
    expect(step1).toBe("close-node-popover");

    // Step 2: popover dismissed (nodePopoverOpen now false) but the selection
    // (ego focus/dim) survived — the next Escape releases focus.
    const step2 = resolveTopologyEscLadderAction({
      ...BASE,
      hasSelection: true,
      nodePopoverOpen: false,
    });
    expect(step2).toBe("deselect");
  });

  it("M-7: a selection with no node popover (e.g. a project, or an already-dismissed popover) deselects in one press", () => {
    expect(
      resolveTopologyEscLadderAction({
        ...BASE,
        hasSelection: true,
        nodePopoverOpen: false,
        hasLocalGraphRoot: true,
      }),
    ).toBe("deselect");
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
