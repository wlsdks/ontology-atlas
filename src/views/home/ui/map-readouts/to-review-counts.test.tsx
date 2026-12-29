import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/ko.json";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { MapEvidence } from "@/features/vault-ontology";
import { MapRecheckLine } from "./MapRecheckLine";
import { TopologyNeuralLegend } from "./TopologyNeuralLegend";
import { FLAT_LINE_BITS } from "@/widgets/ontology-map";
import { TopologyFlatKey } from "./TopologyScopeReadout";

const stale = ["pay", "ship"];
const compared = {
  availability: "measured",
  states: new Map([...stale.map((id) => [id, "stale"] as const), ["list", "current" as const]]),
  stalePaths: new Map(stale.map((id) => [id, {}])),
  movedPaths: new Map(),
  untold: new Map(),
} as unknown as MapEvidence;
const world = vi.hoisted(() => ({ evidence: null as unknown }));
const rows = vi.hoisted(() => ({ reading: false, rows: [] as { slug: string; reason: string }[] }));
vi.mock("@/features/vault-ontology/model/use-review-rows", () => ({ useReviewRows: () => ({ reading: rows.reading, rows: rows.rows }) }));
vi.mock("@/features/vault-ontology/model/use-map-evidence-states", () => ({ useMapEvidenceStates: () => world.evidence }));
vi.mock("@/features/vault-ontology/model/use-code-folders", () => ({ useCodeFolders: () => null }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));

const nodes = ["pay", "ship", "list"].map((id) => ({ id, kind: "capability", evidenceIds: [`capabilities/${id}`] })) as unknown as KnowledgeGraphNode[];
const inKorean = (children: ReactNode) => <IntlProvider locale="ko" messages={messages} timeZone="UTC">{children}</IntlProvider>;
const draw = (evidence = compared) => {
  world.evidence = evidence;
  return render(inKorean(
  <>
    <MapRecheckLine nodes={nodes} vaultHandle={null} readiness={{ state: "unavailable", unbound: null }} onSelectNode={() => {}} />
    <TopologyNeuralLegend evidence={evidence} nodes={nodes} concepts={nodes} focused={false} />
    <TopologyFlatKey evidence={evidence} nodes={nodes} concepts={nodes} selected={false} isInDomain={false} lineKinds={null} links={null} agentMarksFolder={null} />
  </>,
  ));
};

describe("what the map calls to review", () => {
  it("takes one word and one count in the toolbar and in each view's legend", () => {
    rows.rows = [];
    draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 2");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 2$/);
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent("리뷰할 것");
  });

  it("names the amber the map draws and gives no count until the review queue is read", () => {
    rows.rows = [];
    rows.reading = true;
    const first = draw();
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것$/);
    expect(screen.getByTestId("topology-neural-legend")).not.toHaveAttribute("data-evidence-stale");
    expect(screen.getByTestId("topology-flat-key").querySelector('[data-legend-slot="stale"]')).toHaveAttribute("data-legend-key");
    first.unmount();
    rows.reading = false;
    draw();
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 2$/);
  });

  it("says how many could not be told instead of a 0, and beside what is due", () => {
    rows.rows = [];
    const two = "코드와 비교 못 함 2";
    const untold = new Map([["ship", {}], ["list", {}]]) as unknown as MapEvidence["untold"];
    const none = draw({ ...compared, states: new Map(), stalePaths: new Map(), untold });
    const line = screen.getByTestId("topology-recheck-line");
    expect(line).toHaveTextContent(two);
    expect(line).toHaveAccessibleName(two);
    expect(line).not.toHaveAttribute("data-recheck-total");
    expect(screen.getByTestId("topology-neural-legend-untold")).toHaveTextContent(two);
    expect(screen.queryByTestId("topology-neural-legend-stale")).toBeNull();
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent(two);
    none.unmount();
    draw({ ...compared, states: new Map([["pay", "stale"]]), stalePaths: new Map([["pay", {}]]) as unknown as MapEvidence["stalePaths"], untold });
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 1");
    expect(screen.getByTestId("topology-recheck-line")).toHaveAccessibleName(`리뷰할 것 1 · 확인 후 변경됨 0. ${two}`);
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 1$/);
    expect(screen.getByTestId("topology-neural-legend-untold")).toHaveTextContent(two);
  });

  it("names every kind of concept Flat draws, the largest rings included", () => {
    draw();
    const keys = [...screen.getByTestId("topology-flat-key").querySelectorAll("[data-legend-key]")].map((key) => key.textContent);
    expect(keys.slice(0, 3)).toEqual([`${messages.kinds.project} · ${messages.kinds.domain}`, messages.mapDial.keyCapability, messages.kinds.element]);
  });

  it("tells projects from domains, and names the line between them only while it is drawn, once a folder holds several", () => {
    const several = [["shop", "project"], ["ops", "project"], ["pay", "domain"]].map(([id, kind]) => ({ id: id!, kind: kind! }));
    const keysWith = (lineKinds: number) => {
      const { unmount } = render(inKorean(<TopologyFlatKey evidence={compared} nodes={several} concepts={nodes} selected={false} isInDomain={false} lineKinds={lineKinds} links={null} agentMarksFolder={null} />));
      const keys = [...screen.getByTestId("topology-flat-key").querySelectorAll("[data-legend-key]")].map((key) => key.textContent);
      unmount();
      return keys;
    };
    expect(keysWith(FLAT_LINE_BITS.projects).slice(0, 2)).toEqual([messages.mapDial.keyProject, messages.mapDial.keyDomain]);
    expect(keysWith(FLAT_LINE_BITS.projects)).toContain(messages.mapDial.keyProjectLines);
    expect(keysWith(FLAT_LINE_BITS.rest)).not.toContain(messages.mapDial.keyProjectLines);
  });

  it("counts what the review queue holds, says the whole where one of them has no mark, and leaves a person's own decision to Needs you", () => {
    rows.rows = [{ slug: "capabilities/list", reason: "unverifiable" }];
    const first = draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 3");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 3$/);
    first.unmount();
    rows.rows.push({ slug: "notes/open", reason: "unverifiable" });
    const second = draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 4");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 4개 중 3개$/);
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent("리뷰할 것그중 1개는 여기 표시 없음");
    second.unmount();
    rows.rows = [{ slug: "capabilities/list", reason: "raised" }];
    draw();
    expect(screen.getByTestId("topology-recheck-line")).toHaveTextContent("리뷰할 것 2");
    expect(screen.getByTestId("topology-neural-legend-stale")).toHaveTextContent(/^리뷰할 것 2$/);
  });

  it("names the dashed circle only while the map draws one", () => {
    rows.rows = [];
    const uncompared = messages.mapDial.keyUncompared;
    const first = draw();
    expect(screen.getByTestId("topology-flat-key")).not.toHaveTextContent(uncompared);
    first.unmount();
    nodes.push({ id: "gift", kind: "capability", evidenceIds: ["capabilities/gift"] } as unknown as KnowledgeGraphNode);
    draw();
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent(uncompared);
  });
});
