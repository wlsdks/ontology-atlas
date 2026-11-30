import assert from "node:assert/strict";
import test from "node:test";
import { buildWebviewEvidencePayload } from "../lib/verify-macos/evidence-payload.mjs";

test("WebView evidence proves the current ontology-map canvas renderer", () => {
  const evidence = buildWebviewEvidencePayload({
    href: "tauri://localhost/ko/topology/",
    bodyText: "Atlas 지도 INDEX 74 개념",
    markers: {
      topologyMapEngine: "canvas-2d",
      topologyMapViewportVisible: true,
      topologyMapCanvasCount: 1,
      ontologyMapCanvasInkPixels: 128,
    },
  });

  assert.deepEqual(evidence.topologyRenderProof, {
    proof: "ontology-map-canvas-render",
    status: "proved",
    route: "/ko/topology/",
    engine: "canvas-2d",
    viewportVisible: true,
    canvasCount: 1,
    inkPixels: 128,
    agentNextAction:
      "use visual evidence for node-level rendering; do not infer DOM-card counts from the canvas engine",
  });
});

test("v2 canvas evidence stays incomplete without rendered pixels", () => {
  const evidence = buildWebviewEvidencePayload({
    href: "tauri://localhost/ko/topology/",
    bodyText: "Atlas 지도 INDEX 74 개념",
    markers: {
      topologyMapEngine: "canvas-2d",
      topologyMapViewportVisible: true,
      topologyMapCanvasCount: 1,
      ontologyMapCanvasInkPixels: 0,
    },
  });

  assert.equal(evidence.topologyRenderProof.status, "incomplete");
});
