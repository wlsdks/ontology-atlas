import { validateAiSettingsMarkers } from "./ai-settings-contract.mjs";
import { markerNumber } from "./relation-marker-validators.mjs";
import { normalizeTopologySelectedParam, webviewWorkbenchMarkersForPath } from "./webview-env.mjs";

/**
 * What the map's container says in `data-map-engine` (`src/widgets/ontology-map/ui/OntologyMap.tsx`).
 * The probe compiled into the app (`src-tauri/src/app_shell/webview_verify/dom_marker_probe.js`) reads its pixels
 * only for this name, so the three must agree; the payload-contract test reads both files to hold them.
 */
export const ONTOLOGY_MAP_ENGINE = "canvas-2d";

export function validateOntologyMapCanvasEvidence(markers) {
  if (markers?.topologyMapEngine !== ONTOLOGY_MAP_ENGINE) return null;
  if (markerNumber(markers, "ontologyMapCanvasInkPixels") <= 0) {
    return "WebView did not report rendered pixels for the ontology-map canvas";
  }
  return null;
}

export function validateLibrarySurfaceEvidence(markers) {
  if (markers?.librarySurface !== true || markers?.libraryNav !== true) {
    return "WebView did not report a rendered Library surface and navigation";
  }
  return null;
}

/** The map's Documents view (`/docs`): one page heading and either a concept document or the starter. */
export function validateMapDocumentsEvidence(markers) {
  if (markers?.mapNav !== true || markers?.mapDocumentsPanelVisible !== true) {
    return "WebView did not report the map navigation and a visible Documents view";
  }
  if (markerNumber(markers, "mapDocumentsHeadingCount") !== 1) {
    return "WebView did not report exactly one page heading in the Documents view";
  }
  const contentState = markers.mapDocumentsContentState;
  const renderedDocument =
    contentState === "document-reader" &&
    markers.mapDocumentsReaderVisible === true &&
    markers.mapDocumentsStarterVisible !== true;
  const renderedStarter =
    contentState === "ontology-starter" &&
    markers.mapDocumentsStarterVisible === true &&
    markers.mapDocumentsReaderVisible !== true;
  if (!renderedDocument && !renderedStarter) {
    return "WebView did not report either a rendered concept document or the real zero-ontology starter";
  }
  return null;
}

// `write_verify_line` in webview_verify tags window-lifecycle facts with this
// prefix. webview-env.mjs owns the JSON payload prefix; this one is declared here
// because the payload contract is its only reader.
const WINDOW_STATE_PLUGIN_MARKER_PREFIX =
  "[ontology-atlas-window-verify] state_plugin=";

/**
 * The harness's geometry isolation must be observable, not asserted in a comment:
 * `tauri-plugin-window-state` restores and saves real window geometry, so a verify launch that keeps it
 * registered inherits the owner's saved size and overwrites it on exit. The Rust side skips registering
 * the plugin under ONTOLOGY_ATLAS_VERIFY_WEBVIEW and prints `state_plugin=disabled`; this check turns
 * that line into evidence. Absence fails too: a silent launch is indistinguishable from a build where
 * the guard was deleted.
 */
export function validateWindowStatePluginIsolation(launchStdout) {
  const states = String(launchStdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(WINDOW_STATE_PLUGIN_MARKER_PREFIX))
    .map((line) => line.slice(WINDOW_STATE_PLUGIN_MARKER_PREFIX.length).trim());
  if (states.length === 0) {
    return "app never reported the window-state plugin marker (state_plugin=…); the verify launch may have inherited or overwritten the owner's saved window geometry, so its window-size verdict is not trustworthy";
  }
  // One launch prints the marker once. Rejecting *any* non-disabled value (instead
  // of picking one line) also catches a capture polluted by a second app instance.
  const active = states.find((state) => state !== "disabled");
  if (active !== undefined) {
    return `app kept the window-state plugin registered under the verify env (state_plugin=${active || "empty"}); the run may have inherited or overwritten the owner's saved window geometry, so its window-size verdict is not trustworthy`;
  }
  return null;
}

const ISOLATED_STORAGE_PREFIX = "[ontology-atlas-webview-storage] mode=incognito windows=";

/** A checked page plants a folder in its storage, so a window that opened the person's own would overwrite their folder list. */
export function validateStorageIsolation(launchStdout) {
  const counts = String(launchStdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(ISOLATED_STORAGE_PREFIX))
    .map((line) => Number(line.slice(ISOLATED_STORAGE_PREFIX.length)));
  if (counts.length > 0 && counts.every((count) => count > 0)) return null;
  return "app did not say that its window keeps a storage of its own; the run may have read and overwritten the person's own folder list";
}

const FIXTURE_VAULT_GRANT_PREFIX = "[ontology-atlas-verify-vault] ";

/**
 * The WebView store only names the fixture; the app opens it only if Rust granted it
 * for the launch. Without the grant the fixture restores as "grant needed" and the map
 * route falls back to first run, which used to surface as a wrong route. Absence fails
 * too, as with the window-state marker: a build that plants without granting prints
 * nothing.
 */
export function validateFixtureVaultGrant(launchStdout) {
  const verdicts = String(launchStdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(FIXTURE_VAULT_GRANT_PREFIX))
    .map((line) => line.slice(FIXTURE_VAULT_GRANT_PREFIX.length));
  if (verdicts.length === 0) {
    return "app never reported granting the fixture vault ([ontology-atlas-verify-vault] …); an ungranted fixture restores as grant-needed and the map route falls back to first run";
  }
  const refused = verdicts.find((verdict) => !/ granted=true$/.test(verdict));
  if (refused !== undefined) {
    return `app refused the fixture vault for this launch: ${refused}`;
  }
  return null;
}

/** Tauri serves the app from `tauri://localhost` on macOS and Linux and from `http://tauri.localhost` under WebView2. */
const APP_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];

function isAppAddress(href) {
  if (typeof href !== "string") return false;
  try {
    const { protocol, host } = new URL(href);
    return APP_ORIGINS.includes(`${protocol}//${host}`);
  } catch {
    return false;
  }
}

export function validateWebviewVerifyPayload(payload, {
  expectedPath = null,
  expectedFixtureVault = null,
  minWebviewSize = null,
  maxWebviewSize = null,
  requireAiSettings = false,
  expectedAiSettingsBaseUrl = null,
  requireWebviewReducedMotion = false,
  launchStdout = null,
} = {}) {
  if (!payload || typeof payload !== "object") {
    return "missing WebView verification payload";
  }
  if (!isAppAddress(payload.href)) {
    return `WebView did not report the app's own address (${APP_ORIGINS.join(", ")}), but ${payload.href ?? "none"}`;
  }
  if (payload.readyState !== "complete") {
    return `WebView document was not complete (readyState=${payload.readyState ?? "unknown"})`;
  }
  if (payload.visibilityState === "hidden") {
    return (
      "WebView document is hidden: the display is locked or the window is occluded, so WebKit " +
      "stops animation frames and the map never mounts. Unlock the display and run again; " +
      "this run proves nothing about the app."
    );
  }
  if (typeof payload.bodyText !== "string" || payload.bodyText.trim().length === 0) {
    return "WebView body text was empty";
  }
  if (
    payload.title !== "Ontology Atlas" &&
    !(
      typeof payload.title === "string" &&
      /\bontology-atlas\b|Ontology Atlas/.test(payload.title)
    )
  ) {
    return `WebView did not report an Ontology Atlas route title (title=${payload.title ?? "unknown"})`;
  }
  if (!webviewWorkbenchMarkersForPath(expectedPath).every((marker) => marker.test(payload.bodyText))) {
    return "WebView body text did not include Ontology Atlas workbench markers";
  }
  if (!payload.markers || typeof payload.markers !== "object") {
    return "WebView did not report structured markers";
  }
  if (expectedFixtureVault) {
    if (payload.markers.verificationFixtureVaultError) {
      return `WebView fixture vault bootstrap failed: ${payload.markers.verificationFixtureVaultError}`;
    }
    if (payload.markers.verificationFixtureVault !== expectedFixtureVault) {
      return `WebView fixture vault was ${payload.markers.verificationFixtureVault || "missing"}, expected ${expectedFixtureVault}`;
    }
    if (typeof launchStdout === "string") {
      const grantError = validateFixtureVaultGrant(launchStdout);
      if (grantError) return grantError;
    }
  }
  if (
    requireWebviewReducedMotion &&
    payload.markers.ontologyMapPrefersReducedMotion !== true
  ) {
    return "WebView did not report reduced motion from the installed macOS preference";
  }
  // Runs only when the caller hands over the launch stdout: the harness always
  // launches the executable with ONTOLOGY_ATLAS_VERIFY_WEBVIEW set (webviewVerifyEnvPatch
  // has no off switch for it), so possessing that stream is the same fact as "the
  // verify env was set". Placed **before** the size checks: a launch that let the
  // window-state plugin restore geometry taints the very numbers the size checks
  // would otherwise report as evidence, and the cause must be named first.
  if (typeof launchStdout === "string") {
    const storageError = validateStorageIsolation(launchStdout);
    if (storageError) return storageError;
    const windowStatePluginError = validateWindowStatePluginIsolation(launchStdout);
    if (windowStatePluginError) return windowStatePluginError;
  }
  if (minWebviewSize) {
    const width = Number(payload.width);
    const height = Number(payload.height);
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < minWebviewSize.width ||
      height < minWebviewSize.height
    ) {
      return `WebView viewport was ${width || "unknown"}x${height || "unknown"}, expected at least ${minWebviewSize.width}x${minWebviewSize.height}`;
    }
  }
  if (maxWebviewSize) {
    const width = Number(payload.width);
    const height = Number(payload.height);
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width > maxWebviewSize.width ||
      height > maxWebviewSize.height
    ) {
      return `WebView viewport was ${width || "unknown"}x${height || "unknown"}, expected at most ${maxWebviewSize.width}x${maxWebviewSize.height}`;
    }
  }
  const webviewUrl = new URL(payload.href);
  const webviewPath = webviewUrl.pathname;
  // A documents-only folder intentionally has no code map or Docs destination.
  // Its Library route must instead prove both the real surface and its navigation.
  if (/\/changes\/?$/.test(webviewPath)) {
    if (payload.markers.briefingSurface !== true) return "WebView did not report a rendered briefing surface";
    if (payload.markers.briefingRepositoryControl !== true) return "WebView did not report a visible briefing repository control";
  } else if (/\/library\/?$/.test(webviewPath)) {
    const librarySurfaceError = validateLibrarySurfaceEvidence(payload.markers);
    if (librarySurfaceError) return librarySurfaceError;
  } else if (/\/docs\/?$/.test(webviewPath)) {
    const documentsError = validateMapDocumentsEvidence(payload.markers);
    if (documentsError) return documentsError;
  } else {
    if (payload.markers.mapNav !== true) {
      return "WebView did not report the map navigation marker";
    }
    if (payload.markers.libraryNav !== true) {
      return "WebView did not report the Library navigation marker";
    }
  }
  const topologyMapEngine = payload.markers.topologyMapEngine ?? "";
  if (webviewPath.includes("/topology") && topologyMapEngine !== ONTOLOGY_MAP_ENGINE) {
    return `WebView did not report the ontology-map engine (${topologyMapEngine || "missing"})`;
  }
  const ontologyMapCanvasEvidenceError = validateOntologyMapCanvasEvidence(payload.markers);
  if (ontologyMapCanvasEvidenceError) return ontologyMapCanvasEvidenceError;
  if (expectedPath) {
    const expectedUrl = new URL(expectedPath, payload.href);
    const expectedRoute = expectedUrl.search
      ? `${expectedUrl.pathname}${expectedUrl.search}`
      : expectedUrl.pathname;
    const actualRoute = expectedUrl.search
      ? `${webviewPath}${webviewUrl.search}`
      : webviewPath;
    if (actualRoute !== expectedRoute) {
      return `WebView reported route ${actualRoute}, expected ${expectedRoute}`;
    }
  }
  // Placed **after** the route verdict: if the screen is on the wrong route, that
  // fact must be reported first. Reversed, "could not open the settings sheet"
  // reads as the cause.
  if (requireAiSettings) {
    const aiSettingsError = validateAiSettingsMarkers(payload.markers, {
      expectedBaseUrl: expectedAiSettingsBaseUrl,
    });
    if (aiSettingsError) return aiSettingsError;
  }
  const topologySelectedParam = normalizeTopologySelectedParam(
    webviewUrl.searchParams.get("p"),
  );
  if (
    webviewPath.includes("/topology") &&
    webviewPath.startsWith("/ko/") &&
    payload.markers.topologyCommandChromeState !== "collapsed-active-relation"
  ) {
    if (!String(payload.markers.topologyTopRelayoutLabel || "").trim().includes("자동 정렬")) {
      return `WebView Korean map top relayout label was ${payload.markers.topologyTopRelayoutLabel || "missing"}`;
    }
    if (!String(payload.markers.topologyTopSearchLabel || "").trim().includes("검색")) {
      return `WebView Korean map top search label was ${payload.markers.topologyTopSearchLabel || "missing"}`;
    }
  }
  if (
    webviewPath.includes("/topology") &&
    topologySelectedParam &&
    webviewUrl.searchParams.get("mode") !== "path"
  ) {
    const ontologyMapSelectedContextVisible =
      payload.markers.ontologyMapDetailPanelVisible === true;
    if (!ontologyMapSelectedContextVisible) {
      return `WebView did not report a visible map selected node context for ${topologySelectedParam}`;
    }
    if (ontologyMapSelectedContextVisible) {
      const v2SelectedNodeId = String(
        payload.markers.ontologyMapDetailPanelNodeId || "",
      ).trim();
      const v2SelectedNodeKind = String(
        payload.markers.ontologyMapDetailPanelNodeKind || "",
      ).trim();
      const v2SelectedNodeTitle = String(
        payload.markers.ontologyMapDetailPanelNodeTitle || "",
      ).trim();
      if (v2SelectedNodeId !== topologySelectedParam) {
        return `WebView reported canvas-v2 selected node ${v2SelectedNodeId || "unknown"}, expected ${topologySelectedParam}`;
      }
      if (!v2SelectedNodeKind || !v2SelectedNodeTitle) {
        return `WebView reported incomplete canvas-v2 selected node context (${v2SelectedNodeKind || "missing kind"} / ${v2SelectedNodeTitle || "missing title"})`;
      }
      if (payload.markers.topologyAttentionWinner !== "focus-state") {
        return `WebView canvas-v2 selected node attention winner was ${payload.markers.topologyAttentionWinner || "missing"}`;
      }
      if (payload.markers.topologyCommandChromeState !== "selected-node-inspector") {
        return `WebView canvas-v2 selected node command chrome state was ${payload.markers.topologyCommandChromeState || "missing"}`;
      }
      if (payload.markers.topologyUtilityActionLaneVisible === true) {
        return "WebView canvas-v2 selected node utility action lane was visible while inspector owns focus";
      }
      if (
        v2SelectedNodeKind === "project" &&
        payload.markers.ontologyMapProjectSourceReceiptVisible !== true
      ) {
        return "WebView selected project did not expose a project source receipt";
      }
      if (payload.markers.ontologyMapProjectSourceReceiptVisible === true) {
        if (v2SelectedNodeKind !== "project") {
          return "WebView project source receipt was visible for a non-project node";
        }
        if (
          payload.markers.ontologyMapProjectSourceLayout !==
          "status-action-separated"
        ) {
          return `WebView project source layout was ${payload.markers.ontologyMapProjectSourceLayout || "missing"}`;
        }
        if (
          payload.markers.ontologyMapProjectSourceTopGap === "none" &&
          payload.markers.ontologyMapProjectSourceGapVisible === true
        ) {
          return "WebView project source receipt rendered a healthy no-gap row";
        }
        for (const [label, value] of [
          ["receipt/footer", payload.markers.ontologyMapProjectSourceReceiptFooterOverlap],
        ]) {
          if (Number(value || 0) > 0.5) {
            return `WebView project source ${label} overlap was ${value}px²`;
          }
        }
      }
    }
  }
  if (webviewPath.includes("/topology")) {
    // Just under `--map-hysteresis-px` (7px), where a press stops counting as a click.
    const stagePanFloor = 6;
    if (!(Number(payload.markers.topologyStagePanClickCancelPx) >= stagePanFloor)) {
      return `WebView reported an over-sensitive stage pan threshold (${payload.markers.topologyStagePanClickCancelPx ?? "missing"}px, floor ${stagePanFloor}px)`;
    }
  }
  if (
    !Number.isFinite(payload.width) ||
    !Number.isFinite(payload.height) ||
    payload.width <= 0 ||
    payload.height <= 0
  ) {
    return "WebView viewport dimensions were empty";
  }
  return null;
}
