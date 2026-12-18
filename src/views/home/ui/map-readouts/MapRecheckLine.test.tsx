import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import ko from "../../../../../messages/ko.json";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { MapEvidence } from "@/features/vault-ontology";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";

const state = vi.hoisted(() => ({
  evidence: null as MapEvidence | null,
  review: { rows: [] as ReviewQueueRow[], reading: false },
  navigate: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("@/features/vault-ontology", () => ({ useMapEvidenceStates: () => state.evidence, useReviewRows: () => state.review }));
vi.mock("../../model/project-source/use-unbound-project-source", () => ({
  useProjectSourceReadiness: () => ({ state: "unbound", unbound: { nodeId: "project:storefront", count: 1 } }),
}));
import { MapRecheckLine } from "./MapRecheckLine";

const nodes = [
  { id: "project:storefront", kind: "project", title: "Storefront", projectIds: [], evidenceIds: ["storefront"] },
  { id: "capability:closure", kind: "capability", title: "Account closure", projectIds: [], evidenceIds: ["capabilities/account-closure"] },
  { id: "capability:checkout", kind: "capability", title: "Checkout", projectIds: [], evidenceIds: ["capabilities/checkout"] },
] as unknown as KnowledgeGraphNode[];
const raised: ReviewQueueRow[] = [{ slug: "capabilities/account-closure", title: "Account closure", reason: "raised" }];
const evidence = (availability: MapEvidence["availability"], stale: string[] = []): MapEvidence => ({
  availability,
  states: new Map(),
  movedPaths: new Map(),
  stalePaths: new Map(stale.map((id) => [id, { path: "src/a.ts", gone: false, changedAt: null, documentChangedAt: null, commit: null }])),
});

const line = (rows: ReviewQueueRow[], onSelectNode = vi.fn(), locale: "en" | "ko" = "en", vaultHandle: FileSystemDirectoryHandle | null = {} as FileSystemDirectoryHandle) => {
  state.review = { rows, reading: false };
  return (
    <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
      <MapRecheckLine nodes={nodes} vaultHandle={vaultHandle} onSelectNode={onSelectNode} />
    </IntlProvider>
  );
};

describe("MapRecheckLine", () => {
  beforeEach(() => {
    state.navigate.mockReset();
  });

  it("says what is due in one line and opens Changes", async () => {
    state.evidence = evidence("measured", ["capability:closure", "capability:checkout"]);
    render(line(raised));
    const segment = await screen.findByTestId("topology-recheck-line");
    expect(segment).toHaveAttribute("data-recheck-state", "due");
    expect(segment).toHaveAccessibleName("2 to recheck · 0 changed after review · 1 needs a decision");
    // Where the toolbar is narrow the line keeps its count: it is the map's entry to Changes and never hides.
    expect(segment).toHaveTextContent(/2 to recheck2$/);
    expect(segment.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    fireEvent.click(segment);
    expect(state.navigate).toHaveBeenCalledWith({ to: "/$locale/changes/" });
  });

  it("asks for the code folder while code was never compared, and opens the unconnected project", async () => {
    state.evidence = evidence("no-paths");
    const onSelectNode = vi.fn();
    render(line([], onSelectNode, "ko"));
    const segment = await screen.findByTestId("topology-recheck-line");
    expect(segment).toHaveAttribute("data-recheck-state", "unmeasured");
    expect(segment).toHaveAccessibleName("아직 코드와 대조하지 않았어요 · 코드 폴더 연결");
    expect(segment).toHaveTextContent(/코드 폴더 연결$/);
    fireEvent.click(segment);
    expect(onSelectNode).toHaveBeenCalledWith("project:storefront");
  });

  it("counts what is due in the read-only example, which has no folder handle, and opens Changes", async () => {
    state.evidence = evidence("no-paths", ["capability:checkout"]);
    render(line(raised, vi.fn(), "ko", null));
    const segment = await screen.findByTestId("topology-recheck-line");
    expect(segment).toHaveAttribute("data-recheck-state", "due");
    expect(segment).toHaveAccessibleName("다시 볼 개념 2개 · 확인 후 변경됨 0 · 결정 필요 1");
    fireEvent.click(segment);
    expect(state.navigate).toHaveBeenCalledWith({ to: "/$locale/changes/" });
  });

  it("offers no code folder to connect in the read-only example", async () => {
    state.evidence = evidence("no-paths");
    const { container } = render(line([], vi.fn(), "en", null));
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it("draws nothing when nothing is due and the code was compared", async () => {
    state.evidence = evidence("measured");
    const { container } = render(line([]));
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
});
