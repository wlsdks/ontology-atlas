import path from "node:path";
import fs from "node:fs";
import { ONTOLOGY_MAP_ENGINE } from "./payload-contract.mjs";
import { evidenceRoute, markerNumber, markerText } from "./relation-marker-validators.mjs";


export function normalizeVisualEvidenceReference(visualEvidence, visualEvidencePath = null) {
  if (visualEvidence && typeof visualEvidence === "object") {
    const screenshotPath = visualEvidence.screenshotPath ?? visualEvidence.artifactPath;
    if (typeof screenshotPath !== "string" || screenshotPath.trim() === "") return null;
    const screenshotStatus = ["saved", "unavailable", "requested"].includes(
      visualEvidence.screenshotStatus,
    )
      ? visualEvidence.screenshotStatus
      : "requested";
    const reference = {
      screenshotPath: path.resolve(screenshotPath),
      screenshotStatus,
    };
    if (Number.isFinite(visualEvidence.bytes)) {
      reference.bytes = visualEvidence.bytes;
    }
    if (typeof visualEvidence.method === "string" && visualEvidence.method.trim()) {
      reference.method = visualEvidence.method.trim();
    }
    if (typeof visualEvidence.blocker === "string" && visualEvidence.blocker.trim()) {
      reference.blocker = visualEvidence.blocker.trim();
    }
    if (typeof visualEvidence.diagnosticsPath === "string" && visualEvidence.diagnosticsPath.trim()) {
      reference.diagnosticsPath = path.resolve(visualEvidence.diagnosticsPath);
    }
    if (typeof visualEvidence.summary === "string" && visualEvidence.summary.trim()) {
      reference.summary = visualEvidence.summary.trim();
    }
    if (Array.isArray(visualEvidence.nextActions) && visualEvidence.nextActions.length > 0) {
      reference.nextActions = visualEvidence.nextActions
        .filter((action) => typeof action === "string" && action.trim())
        .map((action) => action.trim());
    }
    return reference;
  }
  if (visualEvidencePath) {
    return {
      screenshotPath: path.resolve(visualEvidencePath),
      screenshotStatus: "requested",
    };
  }
  return null;
}


export function buildWebviewEvidencePayload(
  payload,
  {
    capturedAt = new Date().toISOString(),
    visualEvidence = null,
    visualEvidencePath = null,
  } = {},
) {
  const markers = payload?.markers ?? {};
  const visualEvidenceReference = normalizeVisualEvidenceReference(visualEvidence, visualEvidencePath);
  const topologyRenderProof =
    markers.topologyMapEngine === ONTOLOGY_MAP_ENGINE
      ? {
        proof: "ontology-map-canvas-render",
        status:
          markers.topologyMapViewportVisible === true &&
          markerNumber(markers, "topologyMapCanvasCount") >= 1 &&
          markerNumber(markers, "ontologyMapCanvasInkPixels") > 0
            ? "proved"
            : "incomplete",
        route: evidenceRoute(payload?.href),
        engine: markers.topologyMapEngine,
        viewportVisible: markers.topologyMapViewportVisible === true,
        canvasCount: markerNumber(markers, "topologyMapCanvasCount"),
        inkPixels: markerNumber(markers, "ontologyMapCanvasInkPixels"),
        agentNextAction:
          "use visual evidence for node-level rendering; do not infer DOM-card counts from the canvas engine",
      }
      : null;
  const route = evidenceRoute(payload?.href);
  const libraryRoute = /\/library\/?(?:\?|$)/.test(route);
  const librarySurfaceProof = libraryRoute
    ? {
        proof: "library-rendered-surface",
        status: markers.librarySurface === true && markers.libraryNav === true ? "proved" : "incomplete",
        route,
        panelVisible: markers.libraryPanelVisible === true,
      }
    : null;
  const documentsRoute = /\/docs\/?(?:\?|$)/.test(route);
  const documentsContentState = markerText(markers, "mapDocumentsContentState");
  const mapDocumentsProof = documentsRoute
    ? {
        proof: "map-documents-rendered-surface",
        status:
          markers.mapDocumentsPanelVisible === true &&
          markerNumber(markers, "mapDocumentsHeadingCount") === 1 &&
          ["document-reader", "ontology-starter"].includes(documentsContentState)
            ? "proved"
            : "incomplete",
        route,
        headingCount: markerNumber(markers, "mapDocumentsHeadingCount"),
        contentState: documentsContentState,
        readerVisible: markers.mapDocumentsReaderVisible === true,
        starterVisible: markers.mapDocumentsStarterVisible === true,
        agentNextAction:
          documentsContentState === "ontology-starter"
            ? "create-the-first-ontology-nodes"
            : "read-the-selected-ontology-document",
      }
    : null;

  return {
    capturedAt,
    payload,
    ...(visualEvidenceReference ? { visualEvidence: visualEvidenceReference } : {}),
    topologyRenderProof,
    librarySurfaceProof,
    mapDocumentsProof,
  };
}


export function writeWebviewEvidence(payload, outPath, options = {}) {
  if (!outPath) return;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    `${JSON.stringify(buildWebviewEvidencePayload(payload, options), null, 2)}\n`,
  );
  console.log(`[desktop-app-verify:webview-evidence] saved ${path.resolve(outPath)}`);
}
