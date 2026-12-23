import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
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

const layOut = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({ requestOpenVaultLayout: layOut }));

import { askLayoutProgramSync } from "../../../../scripts/design/look/layout-program.mjs";
import { MODEL_VIEW } from "@/shared/lib/open-vault/view-layout/map-wire";
import { settleLayouts } from "../../../../tests/helpers/settle-layouts";
import messages from "../../../../messages/en.json";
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
  tileTrust: (trust) => trust,
  dependents: (count) => String(count),
  regionDependents: (count) => String(count),
};

const props = { nodes, edges, evidence: new Map(), evidenceMeasured: false, staleFiles: new Map(), labels, placement: null, reducedMotion: true };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  chrome.current = { free: { x: 0, y: 0, width: 1000, height: 800 }, blocks: [] };
  layOut.mockReset();
  layOut.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the board while its layout is asked elsewhere", () => {
  const grown = [...nodes, { id: "capability:c9", label: "Capability 9", kind: "capability" }] as unknown as OntologyMapNode[];
  const grownEdges = [...edges, { source: "domain:d", target: "capability:c9", kind: "contains", relationType: "contains" }] as unknown as OntologyMapEdge[];
  const board = (view: Partial<Parameters<typeof OntologyHexBoardMap>[0]>) => (
    <IntlProvider locale="en" messages={messages}>
      <OntologyHexBoardMap {...props} selectedId={null} {...view} />
    </IntlProvider>
  );
  const listed = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("[data-hex-id]")].map((element) => element.dataset.hexId);

  it("keeps the board it drew until the changed graph's answers, then appends to its record", async () => {
    const onPlacement = vi.fn();
    const onDrawnCountChange = vi.fn();
    const { container, rerender } = render(board({ onPlacement, onDrawnCountChange }));
    await settleLayouts();
    const drawn = listed(container);
    expect(drawn).toHaveLength(nodes.length);
    const before = onPlacement.mock.lastCall![0];

    let answer = () => {};
    layOut.mockImplementation((body) => {
      const reply = askLayoutProgramSync(body);
      if (body[0] === MODEL_VIEW) return Promise.resolve(reply);
      return new Promise((resolve) => {
        answer = () => resolve(reply);
      });
    });
    rerender(board({ nodes: grown, edges: grownEdges, onPlacement, onDrawnCountChange }));
    await settleLayouts();
    expect(listed(container), "while the layout is asked").toEqual(drawn);

    answer();
    await settleLayouts();
    expect(listed(container)).toHaveLength(grown.length);
    expect(onDrawnCountChange.mock.calls).toEqual([[nodes.length], [grown.length]]);
    expect(onPlacement.mock.lastCall![0].cells).toMatchObject(before.cells);
  });

  it("keeps the board and offers Arrange again when the layout gives no picture", async () => {
    const onArrangeFailed = vi.fn();
    const { container, rerender } = render(board({ onArrangeFailed }));
    await settleLayouts();
    const drawn = listed(container);

    layOut.mockImplementation(() => Promise.reject("layout-failed"));
    rerender(board({ nodes: grown, edges: grownEdges, onArrangeFailed }));
    await settleLayouts();
    expect(screen.getByTestId("map-arrange-failed").dataset.code).toBe("layout-failed");
    expect(onArrangeFailed).toHaveBeenCalledTimes(1);
    expect(listed(container)).toEqual(drawn);

    layOut.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
    fireEvent.click(screen.getByTestId("map-arrange-again"));
    await settleLayouts();
    expect(screen.queryByTestId("map-arrange-failed")).toBeNull();
    expect(listed(container)).toHaveLength(grown.length);
  });

  it("tells the legend which concepts have no tile because no domain holds them", async () => {
    const loose = [...nodes, { id: "capability:loose", label: "Loose", kind: "capability" }] as unknown as OntologyMapNode[];
    const legend = vi.fn(() => null);
    const { rerender } = render(board({ nodes: loose, legend }));
    await settleLayouts();
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ unplaced: 1, selectedUnplaced: null }));
    rerender(board({ nodes: loose, legend, selectedId: "capability:loose" }));
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ unplaced: 1, selectedUnplaced: "Loose" }));
    rerender(board({ nodes: loose, legend, selectedId: "capability:c0" }));
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ selectedUnplaced: null }));
  });
});
