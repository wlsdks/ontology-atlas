import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/ko.json";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { MapEvidence } from "@/features/vault-ontology";
import { MapRecheckLine } from "./MapRecheckLine";
import { TopologyNeuralLegend } from "./TopologyNeuralLegend";
import { TopologyFlatKey } from "./TopologyScopeReadout";

const stale = ["pay", "ship"];
const evidence = {
  availability: "measured",
  states: new Map([...stale.map((id) => [id, "stale"] as const), ["list", "current" as const]]),
  stalePaths: new Map(stale.map((id) => [id, {}])),
  movedPaths: new Map(),
} as unknown as MapEvidence;
const rows = vi.hoisted(() => ({ rows: [] as { slug: string; reason: string }[] }));
vi.mock("@/features/vault-ontology/model/use-review-rows", () => ({ useReviewRows: () => ({ reading: false, rows: rows.rows }) }));
vi.mock("@/features/vault-ontology/model/use-map-evidence-states", () => ({ useMapEvidenceStates: () => evidence }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));

const nodes = ["pay", "ship", "list"].map((id) => ({ id, kind: "capability", evidenceIds: [`capabilities/${id}`] })) as unknown as KnowledgeGraphNode[];
const inKorean = (children: ReactNode) => <IntlProvider locale="ko" messages={messages} timeZone="UTC">{children}</IntlProvider>;
const draw = () => render(inKorean(
  <>
    <MapRecheckLine nodes={nodes} vaultHandle={null} readiness={{ state: "unavailable", unbound: null }} onSelectNode={() => {}} />
    <TopologyNeuralLegend evidence={evidence} nodeIds={nodes.map((n) => n.id)} concepts={nodes} focused={false} />
    <TopologyFlatKey evidence={evidence} selected={false} lineKinds={null} links={null} />
  </>,
));

describe("what the map calls to review", () => {
  it("takes one word and one count in the toolbar and in each view's legend", () => {
    rows.rows = [];
    draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 2");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 2$/);
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent("리뷰할 것");
  });

  it("names every kind of concept Flat draws, the largest rings included", () => {
    draw();
    const keys = [...screen.getByTestId("topology-flat-key").querySelectorAll("[data-legend-key]")].map((key) => key.textContent);
    expect(keys.slice(0, 3)).toEqual([`${messages.kinds.project} · ${messages.kinds.domain}`, messages.kinds.capability, messages.kinds.element]);
  });

  it("says the whole where the map marks only a part of it", () => {
    rows.rows = [{ slug: "capabilities/list", reason: "raised" }];
    draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 3");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 3개 중 2개$/);
  });
});
