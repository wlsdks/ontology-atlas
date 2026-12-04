import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const chrome = vi.hoisted(() => ({
  current: { free: { x: 0, y: 0, width: 1000, height: 800 }, blocks: [] as { x: number; y: number; width: number; height: number }[] },
}));

vi.mock("../morph/hex-marks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../morph/hex-marks")>()),
  hexMapChrome: vi.fn(() => chrome.current),
  hexFreeArea: vi.fn(() => chrome.current.free),
  readHexRoom: vi.fn(() => ({ x: 0, y: 0, width: 800, height: 600 })),
  hexRestCamera: vi.fn(() => ({ R: 20, ox: 300, oy: 300 })),
}));

import { hexMapChrome } from "../morph/hex-marks";
import { computeHexBoard } from "../model/board/hex-board";
import type { OntologyMapEdge, OntologyMapNode } from "./OntologyMap";
import { OntologyHexBoardMap } from "./OntologyHexBoardMap";
import type { HexBoardLabels } from "./hex-board/hex-board-labels";

const nodes = [
  { id: "project:p", label: "Project", kind: "project" },
  { id: "domain:d", label: "Domain", kind: "domain" },
  ...[0, 1, 2, 3, 4].map((i) => ({ id: `capability:c${i}`, label: `Capability ${i}`, kind: "capability" })),
] as unknown as OntologyMapNode[];
const edges = [
  { source: "project:p", target: "domain:d", kind: "contains", relationType: "contains" },
  ...[0, 1, 2, 3, 4].map((i) => ({ source: "domain:d", target: `capability:c${i}`, kind: "contains", relationType: "contains" })),
  { source: "capability:c1", target: "capability:c0", kind: "depends", relationType: "depends_on" },
] as unknown as OntologyMapEdge[];

const labels: HexBoardLabels = {
  staleOnly: () => "stale",
  regionsOnly: "regions",
  widened: "widened",
  tooltip: ({ name }) => name,
  domainMeta: () => "meta",
  domainStale: () => null,
  projectMeta: null,
  plateSub: () => "sub",
  relief: "relief",
  dependents: (count) => String(count),
  regionDependents: (count) => String(count),
};

const props = { nodes, edges, evidence: new Map(), evidenceMeasured: false, staleFiles: new Map(), labels, placement: null, reducedMotion: true };

function tooltipX(container: HTMLElement): number {
  const tip = container.querySelector<HTMLElement>('[data-testid="hex-board-tooltip"]')!;
  expect(tip.hidden).toBe(false);
  return Number(/translate\((-?[\d.]+)px/.exec(tip.style.transform)![1]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  chrome.current = { free: { x: 0, y: 0, width: 1000, height: 800 }, blocks: [] };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the hex board tooltip after a selection clears", () => {
  it("keeps clear of the chrome as it is now, not as it was while the inspector closed", () => {
    const layout = computeHexBoard(
      nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind })),
      edges.map((e) => ({ source: e.source, target: e.target, kind: e.kind, relationType: e.relationType })),
      { prior: null, aspect: 800 / 600 },
    );
    const tile = layout.byId.get("capability:c3")!;
    const x = 300 + tile.x * 20;
    const y = 300 + tile.y * 20;

    const { container, rerender } = render(<OntologyHexBoardMap {...props} selectedId={null} />);
    rerender(<OntologyHexBoardMap {...props} selectedId="capability:c0" />);
    act(() => {
      vi.runOnlyPendingTimers();
    });

    chrome.current = { free: { x: 0, y: 0, width: x + 10, height: 800 }, blocks: [] };
    rerender(<OntologyHexBoardMap {...props} selectedId={null} />);
    chrome.current = { free: { x: 0, y: 0, width: 1000, height: 800 }, blocks: [] };

    fireEvent.pointerMove(container.querySelector("canvas")!, { clientX: x, clientY: y, pointerId: 1 });
    expect(tooltipX(container)).toBe(Math.round(x + 20 + 8));
  });
});

describe("the hex board's chrome while nothing is selected", () => {
  it("keeps the chrome it read when the board is laid out again, so the next hover measures none", () => {
    const grown = [...nodes, { id: "capability:c5", label: "Capability 5", kind: "capability" }] as unknown as OntologyMapNode[];
    const grownEdges = [...edges, { source: "domain:d", target: "capability:c5", kind: "contains", relationType: "contains" }] as unknown as OntologyMapEdge[];
    const tree = (n: readonly OntologyMapNode[], e: readonly OntologyMapEdge[]) =>
      [n.map((x) => ({ id: x.id, label: x.label, kind: x.kind })), e.map((x) => ({ source: x.source, target: x.target, kind: x.kind, relationType: x.relationType }))] as const;
    const first = computeHexBoard(...tree(nodes, edges), { prior: null, aspect: 800 / 600 });
    const tile = computeHexBoard(...tree(grown, grownEdges), { prior: first.record, aspect: 800 / 600 }).byId.get("capability:c3")!;

    const { container, rerender } = render(<OntologyHexBoardMap {...props} selectedId={null} />);
    act(() => {
      vi.runOnlyPendingTimers();
    });
    rerender(<OntologyHexBoardMap {...props} nodes={grown} edges={grownEdges} selectedId={null} />);
    const readsBeforeHover = vi.mocked(hexMapChrome).mock.calls.length;

    fireEvent.pointerMove(container.querySelector("canvas")!, { clientX: 300 + tile.x * 20, clientY: 300 + tile.y * 20, pointerId: 1 });

    tooltipX(container);
    expect(vi.mocked(hexMapChrome).mock.calls.length, "chrome readings on the hover").toBe(readsBeforeHover);
  });
});
