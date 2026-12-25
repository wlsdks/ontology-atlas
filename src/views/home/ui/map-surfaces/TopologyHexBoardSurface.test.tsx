import type { ComponentProps, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import type { ToReviewCounts } from "@/features/vault-ontology";
import type { HexBoardLabels } from "@/widgets/ontology-map";
import messages from "../../../../../messages/en.json";

const board = vi.hoisted(() => ({ unplaced: 0, selectedUnplaced: null as string | null }));
const tiles = vi.hoisted(() => ({ evidence: null as ReadonlyMap<string, string> | null, projectMeta: null as ((id: string) => string | null) | null, domainStale: null as HexBoardLabels["domainStale"] | null, measured: false, due: null as ToReviewCounts | null }));

vi.mock("@/widgets/ontology-map", () => ({
  OntologyHexBoardMap: ({ legend, labels, evidence, evidenceMeasured }: { labels: Pick<HexBoardLabels, "projectMeta" | "domainStale">; legend: (state: object) => ReactNode; evidence: ReadonlyMap<string, string>; evidenceMeasured: boolean }) => {
    Object.assign(tiles, { evidence, measured: evidenceMeasured, projectMeta: labels.projectMeta, domainStale: labels.domainStale });
    return legend({ focused: false, relief: false, dependentsMax: 0, tally: { matches: 0, changed: 0, unchecked: 0 }, checkFirst: null, ...board });
  },
}));
vi.mock("@/features/vault-ontology", async () => ({
  dueOf: (await import("@/features/vault-ontology/model/to-review-counts")).dueOf,
  useMapEvidenceStates: () => ({ availability: "app-only", states: new Map(), movedPaths: new Map() }),
  useRecheckedConcepts: () => new Set(),
  useToReviewCounts: () => tiles.due,
}));
vi.mock("../../model/map-canvas/hex-board-placement-store", () => ({ useHexPlacement: () => ({ placement: null, onPlacement: () => {} }) }));

import { TopologyHexBoardSurface } from "./TopologyHexBoardSurface";

const surface = {
  nodes: [], edges: [], insightNodes: [], census: null, keysBlocked: false, vaultKey: "v", selectedId: null, onSelect: vi.fn(), onPaneClick: vi.fn(), onFreeCameraMove: vi.fn(),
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

describe("the Hex tiles", () => {
  it("mark a concept the toolbar counts as to review though its code was not compared, and nothing else", () => {
    tiles.due = { kind: "due", total: 1, changed: 0, raised: 1, due: new Set(["refund"]), untold: 0 };
    const { unmount } = render(
      <IntlProvider locale="en" messages={messages}>
        <TopologyHexBoardSurface {...surface} />
      </IntlProvider>,
    );
    unmount();
    tiles.due = null;
    expect([...tiles.evidence!]).toEqual([["refund", "stale"]]);
    expect(tiles.measured).toBe(true);
  });
});

describe("the line under a domain's name", () => {
  it("claims nothing is to review only where every capability was compared", () => {
    const { unmount } = render(
      <IntlProvider locale="en" messages={messages}>
        <TopologyHexBoardSurface {...surface} />
      </IntlProvider>,
    );
    unmount();
    expect(tiles.domainStale!(null)).toBeNull();
    expect(tiles.domainStale!({ stale: 0, unchecked: 0 })).toBe("no caps to review");
    expect(tiles.domainStale!({ stale: 0, unchecked: 3 })).toBe("3 not compared with code");
    expect(tiles.domainStale!({ stale: 2, unchecked: 3 })).toBe("2 caps to review");
  });
});

describe("the count beside a project's name", () => {
  it("is what that project holds, not what the folder does", () => {
    const census = new Map([["shop", { domainCount: 0, capabilityCount: 3, elementCount: 4, total: 7 }]]);
    render(
      <IntlProvider locale="en" messages={messages}>
        <TopologyHexBoardSurface {...surface} census={census} />
      </IntlProvider>,
    );
    expect(tiles.projectMeta!("shop")).toBe("7 concepts");
    expect(tiles.projectMeta!("other")).toBeNull();
  });
});

describe("the Hex legend's word on concepts it has no tile for", () => {
  it("counts them, names the chosen one, and is silent when there is none", () => {
    expect(legendWith({ unplaced: 0, selectedUnplaced: null })).toBeNull();
    expect(legendWith({ unplaced: 1, selectedUnplaced: null })).toBe("1 without a domain, so without a tile");
    expect(legendWith({ unplaced: 2, selectedUnplaced: "Refunds" })).toBe("“Refunds” belongs to no domain, so this view has no tile for it.");
  });
});
