import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_VIEW } from "@/shared/lib/open-vault/view-layout/map-wire";
import { askLayoutProgram } from "../../../../scripts/design/look/layout-program.mjs";
import { resolveDialTokens } from "../dial/tokens";
import { resolveFlatGraphTokens } from "../flat-graph/tokens";
import type { OntologyMapTokens } from "../tokens/read-map-tokens";
import type { OntologyMapEdge, OntologyMapNode } from "../ui/OntologyMap";
import type { MapLayoutTarget } from "./MapLayoutMorphOverlay";

const css = readFileSync("app/styles/map-dial-tokens.css", "utf8");
const dialTokens = resolveDialTokens((v) => (v === "--map-panel-text-primary" ? "#f4f4f8" : css.match(new RegExp(`${v}:\\s*([^;]+);`))?.[1] ?? ""));
const graphCss = ["app/styles/map-graph-tokens.css", "app/styles/tokens.css"].map((f) => readFileSync(f, "utf8")).join("\n");
const graphTokens = resolveFlatGraphTokens((v) => graphCss.match(new RegExp(`${v}:\\s*([^;]+);`))?.[1] ?? "");
const mapTokens = {
  radiusProject: 20, radiusDomain: 14, radiusCapability: 8, radiusElement: 5,
  layoutRingDomain: 250, layoutRingCapability: 145, layoutRingElement: 90,
  edgeBowContains: 70, edgeBowDepends: 92, edgeBlendContains: 0.46, starCount: 2,
  cameraScaleMax: 4, cameraScaleMin: 0.05, cameraSmallGraphScaleMax: 2, overviewEntryRatio: 0.95,
  safeInsetTop: 0, safeInsetBottom: 0, safeInsetLeft: 0, safeInsetRight: 0, canvasBgNear: "#0a0a0c",
} as unknown as OntologyMapTokens;

/** The app's `open_vault_layout`, answered by its own Rust code through `site-data layout`; the model a layout is asked about comes of itself. */
const layOut = vi.fn((bytes: Uint8Array): Promise<Uint8Array> => askLayoutProgram(bytes));

vi.mock("../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => mapTokens }));
vi.mock("../tokens/read-hex-board-tokens", () => ({
  readHexBoardTokensOrNull: () => ({ faceProject: ["#111"], hub: "#222", faceDomain: ["#333"], rimDomain: "#444", face: ["#555"], rim: "#666", ground: "#777" }),
}));
vi.mock("../dial/tokens", async (load) => ({ ...(await load<typeof import("../dial/tokens")>()), readDialTokens: () => dialTokens }));
vi.mock("../flat-graph/tokens", async (load) => ({ ...(await load<typeof import("../flat-graph/tokens")>()), readFlatGraphTokens: () => graphTokens }));
vi.mock("@/shared/lib/open-vault/tauri-open-vault", async (load) => ({
  ...(await load<typeof import("@/shared/lib/open-vault/tauri-open-vault")>()),
  requestOpenVaultLayout: (bytes: Uint8Array) => (bytes[0] === MODEL_VIEW ? askLayoutProgram(bytes) : layOut(bytes)),
}));

const mapNode = (id: string, kind: OntologyMapNode["kind"]): OntologyMapNode => ({
  id, label: id, kind, size: 1, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0,
});
const edge = (source: string, target: string, relationType: string): OntologyMapEdge => ({
  source, target, relationType, relationQuality: null, evidenceCount: 0, kind: relationType === "contains" ? "contains" : "depends", declaredBySlug: null,
});
const nodes: OntologyMapNode[] = [mapNode("p", "project")];
const edges: OntologyMapEdge[] = [];
for (let d = 0; d < 7; d += 1) {
  nodes.push(mapNode(`d${d}`, "domain"));
  edges.push(edge("p", `d${d}`, "contains"));
  for (let c = 0; c < 3; c += 1) {
    nodes.push(mapNode(`d${d}c${c}`, "capability"));
    edges.push(edge(`d${d}`, `d${d}c${c}`, "contains"));
  }
}

const host = document.createElement("canvas");
host.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, toJSON: () => ({}) });
host.style.width = "1200px";
host.style.height = "800px";
document.body.append(host);

/** A fresh page: the layout client numbers and keeps replies per page. */
beforeEach(() => {
  vi.resetModules();
  layOut.mockReset();
  layOut.mockImplementation((bytes) => askLayoutProgram(bytes));
});

async function predictor() {
  const { predictMapLayoutTarget } = await import("./map-marks");
  return () =>
    predictMapLayoutTarget("flat", {
      dataSourceKey: null, nodes, edges, hexPlacement: null, expandStructure: "disc", overviewFit: "spine", expandedParents: new Set(),
    }, host, new AbortController().signal) as Promise<MapLayoutTarget | null>;
}

describe("predicted Flat marks under the domain graph", () => {
  it("lands every domain and capability, each capability nearest its own domain", async () => {
    const predicted = await predictor();
    const marks = new Map((await predicted())!.marks.map((m) => [m.id, m]));
    for (let d = 0; d < 7; d += 1) {
      const domain = marks.get(`d${d}`);
      expect(domain, `d${d}`).toBeDefined();
      for (let c = 0; c < 3; c += 1) {
        const cap = marks.get(`d${d}c${c}`)!;
        expect(cap, `d${d}c${c}`).toBeDefined();
        const own = Math.hypot(cap.x - domain!.x, cap.y - domain!.y);
        for (let o = 0; o < 7; o += 1) {
          if (o === d) continue;
          const other = marks.get(`d${o}`)!;
          expect(Math.hypot(cap.x - other.x, cap.y - other.y), `d${d}c${c} vs d${o}`).toBeGreaterThan(own);
        }
      }
    }
  });

  it("looks like Flat's own discs, round and one ink whatever the kind", async () => {
    const predicted = await predictor();
    const looks = new Set((await predicted())!.marks.map((m) => `${m.shape} ${m.fill} ${m.stroke}`));
    expect([...looks]).toEqual([expect.stringMatching(/^disc #/)]);
  });

  it("has no marks while the layout's reply is pending, and the reply's once it comes", async () => {
    let answer: (bytes: Uint8Array) => void = () => {};
    const held = new Promise<Uint8Array>((resolve) => {
      answer = resolve;
    });
    let request: Uint8Array | null = null;
    layOut.mockImplementation((bytes) => {
      request = bytes.slice();
      return held;
    });
    const predicted = await predictor();
    let settled = false;
    const target = predicted().then((placed) => {
      settled = true;
      return placed;
    });
    await vi.waitFor(() => expect(request).not.toBeNull());
    expect(settled, "the prediction answered before the layout did").toBe(false);
    answer(await askLayoutProgram(request!));
    expect((await target)!.marks.length).toBeGreaterThan(0);
  });

  it("sends one layout request for two predictions of one picture, and none for a third once it settled", async () => {
    const predicted = await predictor();
    const [first, second] = await Promise.all([predicted(), predicted()]);
    expect(layOut).toHaveBeenCalledTimes(1);
    const third = await predicted();
    expect(layOut).toHaveBeenCalledTimes(1);
    expect(second!.marks).toEqual(first!.marks);
    expect(third!.marks).toEqual(first!.marks);
  });

  it.each([
    ["a cancelled reply", "cancelled", () => Promise.reject("cancelled")],
    ["a failed layout", "layout-failed", () => Promise.reject("layout-failed")],
    [
      "a reply with the seeded placement",
      "layout-failed",
      async (bytes: Uint8Array) => {
        const reply = (await askLayoutProgram(bytes)).slice();
        reply[5] = 1;
        return reply;
      },
    ],
  ])("rejects with the layout's code for %s", async (_case, code, answer) => {
    layOut.mockImplementation(answer);
    const predicted = await predictor();
    // The page's own module, as the prediction's failures are made by it.
    const { failureCodeOf } = await import("@/shared/lib/failures/failure-code");
    const failure = await predicted().then(() => null, (error: unknown) => error);
    expect(failureCodeOf(failure), String(failure)).toBe(code);
  });
});

describe("predicted marks of the hex board", () => {
  const predictHex = async () => {
    const { predictMapLayoutTarget } = await import("./map-marks");
    return predictMapLayoutTarget("hex", { dataSourceKey: null, nodes, edges, hexPlacement: null, expandStructure: "disc", overviewFit: "spine", expandedParents: new Set() }, host, new AbortController().signal);
  };

  it("stand on the tiles of the layout the board then asks for itself, fitted to the room", async () => {
    const target = (await predictHex())!;
    const { readHexRoom, hexRestCamera } = await import("./hex-marks");
    const { askHexBoard } = await import("../model/board/hex-board-answer");
    const { askRustForMapModel } = await import("../model/map-model");
    const room = readHexRoom(host, 1200, 800);
    const { layout } = await askHexBoard(await askRustForMapModel(nodes, edges), { aspect: room.width / room.height, kept: null });
    expect(layOut, "the board shares the prediction's layout").toHaveBeenCalledTimes(1);
    const cam = hexRestCamera(layout, room);
    expect(target.ground).toBe("#777");
    expect(target.marks.map((m) => [m.id, m.x, m.y])).toEqual(layout.tiles.map((t) => [t.id, cam.ox + t.x * cam.R, cam.oy + t.y * cam.R]));
  });

  it("reject with the layout's code when there is no board", async () => {
    layOut.mockImplementation(() => Promise.reject("layout-failed"));
    await expect(predictHex()).rejects.toBe("layout-failed");
  });
});
