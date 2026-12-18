import { act, fireEvent, render, screen } from "@testing-library/react";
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
import { layOutHexBoard } from "../../../../tests/helpers/view-layouts";
import messages from "../../../../messages/en.json";
import { hexMapChrome } from "../morph/hex-marks";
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
  layOut.mockReset();
  layOut.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the hex board tooltip after a selection clears", () => {
  it("keeps clear of the chrome as it is now, not as it was while the inspector closed", async () => {
    const { layout } = layOutHexBoard(nodes, edges, { aspect: 800 / 600 });
    const tile = layout.byId.get("capability:c3")!;
    const x = 300 + tile.x * 20;
    const y = 300 + tile.y * 20;

    const { container, rerender } = render(<OntologyHexBoardMap {...props} selectedId={null} />);
    await settleLayouts();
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
  it("keeps the chrome it read when the board is laid out again, so the next hover measures none", async () => {
    const grown = [...nodes, { id: "capability:c5", label: "Capability 5", kind: "capability" }] as unknown as OntologyMapNode[];
    const grownEdges = [...edges, { source: "domain:d", target: "capability:c5", kind: "contains", relationType: "contains" }] as unknown as OntologyMapEdge[];
    const { layout: first } = layOutHexBoard(nodes, edges, { aspect: 800 / 600 });
    const tile = layOutHexBoard(grown, grownEdges, { kept: first.record, aspect: 800 / 600 }).layout.byId.get("capability:c3")!;

    const { container, rerender } = render(<OntologyHexBoardMap {...props} selectedId={null} />);
    await settleLayouts();
    act(() => {
      vi.runOnlyPendingTimers();
    });
    rerender(<OntologyHexBoardMap {...props} nodes={grown} edges={grownEdges} selectedId={null} />);
    await settleLayouts();
    const readsBeforeHover = vi.mocked(hexMapChrome).mock.calls.length;

    fireEvent.pointerMove(container.querySelector("canvas")!, { clientX: 300 + tile.x * 20, clientY: 300 + tile.y * 20, pointerId: 1 });

    tooltipX(container);
    expect(vi.mocked(hexMapChrome).mock.calls.length, "chrome readings on the hover").toBe(readsBeforeHover);
  });
});

describe("the board's footer before its first layout", () => {
  it("shows no legend count until the board is laid out, then shows the one it counted", async () => {
    let answer = () => {};
    layOut.mockImplementation((body) => {
      const reply = askLayoutProgramSync(body);
      if (body[0] === MODEL_VIEW) return Promise.resolve(reply);
      return new Promise((resolve) => {
        answer = () => resolve(reply);
      });
    });
    const legend = ({ tally }: { tally: { unchecked: number } }) => <span data-testid="tally-unchecked">{tally.unchecked}</span>;
    render(
      <IntlProvider locale="en" messages={messages}>
        <OntologyHexBoardMap {...props} selectedId={null} legend={legend} />
      </IntlProvider>,
    );
    await settleLayouts();
    const footer = screen.getByTestId("hex-board-footer");
    const whileAsked = { ariaHidden: footer.getAttribute("aria-hidden"), invisible: footer.classList.contains("invisible") };

    answer();
    await settleLayouts();
    expect(whileAsked, "while the first layout is asked").toEqual({ ariaHidden: "true", invisible: true });
    expect(footer).not.toHaveAttribute("aria-hidden");
    expect(footer).not.toHaveClass("invisible");
    expect(screen.getByTestId("tally-unchecked")).toHaveTextContent("5");
  });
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
});
