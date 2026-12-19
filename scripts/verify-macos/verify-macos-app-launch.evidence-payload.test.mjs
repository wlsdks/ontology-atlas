import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import * as verifier from "./verify-macos-app-launch.mjs";

test("WebView evidence names the screenshot taken of the window, saved or unavailable", () => {
  const payload = { href: "tauri://localhost/ko/topology/", markers: {} };
  const reference = (visualEvidence) =>
    verifier.buildWebviewEvidencePayload(payload, { visualEvidence }).visualEvidence;

  assert.deepEqual(
    reference({ screenshotPath: ".tmp/window.png", screenshotStatus: "saved", bytes: 733308, method: "window-id" }),
    { screenshotPath: path.resolve(".tmp/window.png"), screenshotStatus: "saved", bytes: 733308, method: "window-id" },
  );
  assert.deepEqual(
    reference({
      screenshotPath: ".tmp/window.png",
      screenshotStatus: "unavailable",
      blocker: "screen-capture-returned-blank-image",
      diagnosticsPath: ".tmp/window.png.diagnostics.json",
      summary: "screencapture returned a blank or low-contrast image.",
    }),
    {
      screenshotPath: path.resolve(".tmp/window.png"),
      screenshotStatus: "unavailable",
      blocker: "screen-capture-returned-blank-image",
      diagnosticsPath: path.resolve(".tmp/window.png.diagnostics.json"),
      summary: "screencapture returned a blank or low-contrast image.",
    },
  );
  assert.ok(!("visualEvidence" in verifier.buildWebviewEvidencePayload(payload)), "a run without a screenshot names none");
});

test("WebView evidence records a rendered zero-ontology starter in the map's Documents view", () => {
  const evidence = verifier.buildWebviewEvidencePayload({
    href: "tauri://localhost/ko/docs/",
    markers: {
      mapNav: true,
      mapDocumentsPanelVisible: true,
      mapDocumentsHeadingCount: 1,
      mapDocumentsContentState: "ontology-starter",
      mapDocumentsReaderVisible: false,
      mapDocumentsStarterVisible: true,
    },
  });

  assert.equal(evidence.librarySurfaceProof, null);
  assert.deepEqual(evidence.mapDocumentsProof, {
    proof: "map-documents-rendered-surface",
    status: "proved",
    route: "/ko/docs/",
    headingCount: 1,
    contentState: "ontology-starter",
    readerVisible: false,
    starterVisible: true,
    agentNextAction: "create-the-first-ontology-nodes",
  });
});

test("WebView evidence records the rendered Wiki surface", () => {
  const evidence = verifier.buildWebviewEvidencePayload({
    href: "tauri://localhost/ko/library/",
    markers: { libraryNav: true, librarySurface: true, libraryPanelVisible: true },
  });

  assert.deepEqual(evidence.librarySurfaceProof, {
    proof: "library-rendered-surface",
    status: "proved",
    route: "/ko/library/",
    panelVisible: true,
  });
});
