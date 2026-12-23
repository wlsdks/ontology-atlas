import type { ComponentProps, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/en.json";

const board = vi.hoisted(() => ({ unplaced: 0, selectedUnplaced: null as string | null }));

vi.mock("@/widgets/ontology-map", () => ({
  OntologyHexBoardMap: ({ legend }: { legend: (state: object) => ReactNode }) =>
    legend({ focused: false, relief: false, dependentsMax: 0, tally: { matches: 0, changed: 0, unchecked: 0 }, checkFirst: null, ...board }),
}));
vi.mock("@/features/vault-ontology", () => ({
  useMapEvidenceStates: () => ({ availability: "app-only", states: new Map(), movedPaths: new Map() }),
  useRecheckedConcepts: () => new Set(),
}));
vi.mock("../../model/map-canvas/hex-board-placement-store", () => ({ useHexPlacement: () => ({ placement: null, onPlacement: () => {} }) }));
vi.mock("../map-readouts/use-to-review-counts", () => ({ useToReviewCounts: () => null }));

import { TopologyHexBoardSurface } from "./TopologyHexBoardSurface";

const surface = {
  nodes: [], edges: [], insightNodes: [], vaultKey: "v", selectedId: null, onSelect: vi.fn(), onPaneClick: vi.fn(), onFreeCameraMove: vi.fn(),
  reducedMotion: true, arrivedByMorph: false, navigationSpeed: "standard", fitViewToken: 0, heldCamera: null,
} as unknown as ComponentProps<typeof TopologyHexBoardSurface>;

function legendWith(state: typeof board) {
  Object.assign(board, state);
  const { unmount } = render(
    <IntlProvider locale="en" messages={messages}>
      <TopologyHexBoardSurface {...surface} />
    </IntlProvider>,
  );
  const said = screen.queryByTestId("hex-board-unplaced")?.textContent ?? null;
  unmount();
  return said;
}

describe("the Hex key", () => {
  it("says each state only while a tile is in it, and why nothing was compared", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <TopologyHexBoardSurface {...surface} />
      </IntlProvider>,
    );
    expect(screen.getByTestId("hex-board-legend")).toHaveTextContent(new RegExp(`^${messages.topology.hexBoard.evidenceNeedsFolder}$`));
  });
});

describe("the Hex legend's word on concepts it has no tile for", () => {
  it("counts them, names the chosen one, and is silent when there is none", () => {
    expect(legendWith({ unplaced: 0, selectedUnplaced: null })).toBeNull();
    expect(legendWith({ unplaced: 1, selectedUnplaced: null })).toBe("1 without a domain, so without a tile");
    expect(legendWith({ unplaced: 2, selectedUnplaced: "Refunds" })).toBe("“Refunds” belongs to no domain, so this view has no tile for it.");
  });
});
