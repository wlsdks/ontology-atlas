import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

import {
  parseWebviewVerifyPayload,
  validateWebviewVerifyPayload,
} from "./verify-macos-app-launch.mjs";
import {
  WEBVIEW_WORKBENCH_MARKERS,
  markerText,
  webviewWorkbenchMarkersForPath,
} from "../lib/verify-macos/webview-env.mjs";
import {
  ONTOLOGY_MAP_ENGINE,
  validateMapDocumentsEvidence,
  validateOntologyMapCanvasEvidence,
  validateStorageIsolation,
  validateWindowStatePluginIsolation,
} from "../lib/verify-macos/payload-contract.mjs";

/**
 * **Installed-app WebView payload contract: measures only what runs on every deploy.**
 *
 * Payload shape, route, fixture vault, reduced motion and WebView size are what
 * `pnpm desktop:deploy:app` passes every session, and
 * `tests/contract/desktop/desktop-probe-markers.contract.test.ts` stops retired probe
 * requirements coming back. A smaller file is not a weaker check: assertions aimed at DOM that
 * does not exist were green only because nobody ran them.
 */

const MESSAGES_DIR = new URL("../../messages/", import.meta.url);
const CATALOGUE_LOCALES = readdirSync(MESSAGES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const message = (locale, namespace, keyPath) =>
  keyPath
    .split(".")
    .reduce((node, key) => node?.[key], JSON.parse(readFileSync(new URL(`${locale}/${namespace}.json`, MESSAGES_DIR), "utf8")));
/** The labels the rail draws, in the order a person reads them. */
const railText = (locale) => ["forYou", "map", "architecture", "library", "agents"].map((key) => message(locale, "navRail", key)).join("\n");

/**
 * The minimal payload that passes the contract — each check is verified by
 * breaking one thing at a time from here.
 *
 * ⚠️ **Uses the docs route.** `/topology` carries further live requirements
 * (the ontology-map engine, Korean chrome labels, stage pan thresholds, …). Filling all of
 * those into the minimal payload would turn this test into **a copy of the map's
 * requirement list rather than a measurement of the general contract**. That the
 * map's requirements are still alive is verified separately by the last test
 * below.
 */
function validPayload({ markers: markerOverrides, ...overrides } = {}) {
  return {
    href: "tauri://localhost/ko/docs/",
    title: "Ontology Atlas",
    bodyText: railText("ko"),
    bodyChildren: 21,
    readyState: "complete",
    bg: "rgb(8, 9, 10)",
    color: "rgb(247, 248, 248)",
    width: 1512,
    height: 917,
    // Markers are **merged** — overwriting drops the shell markers and a different
    // check fails first (this misled the author twice while writing these tests).
    markers: {
      mapNav: true,
      libraryNav: true,
      mapDocumentsPanelVisible: true,
      mapDocumentsHeadingCount: 1,
      mapDocumentsContentState: "document-reader",
      mapDocumentsReaderVisible: true,
      ...markerOverrides,
    },
    ...overrides,
  };
}

const OWN_STORAGE = "[ontology-atlas-webview-storage] mode=incognito windows=1";

test("payload contract · the workbench markers accept the rail in every catalogue locale, and no page without it", () => {
  const accepts = (body) => WEBVIEW_WORKBENCH_MARKERS.every((marker) => marker.test(body));
  for (const locale of CATALOGUE_LOCALES) {
    assert.equal(accepts(railText(locale)), true, `${locale}: ${JSON.stringify(railText(locale))}`);
    assert.equal(accepts(message(locale, "navRail", "map")), false, `${locale}: one label is not a drawn rail`);
  }
  assert.equal(accepts("Ontology Atlas\nLoading"), false);
});

test("payload contract · the Agents route proves itself by its own body without map copy", () => {
  const markers = webviewWorkbenchMarkersForPath("/ko/agents/");
  assert.equal(
    markers.every((marker) =>
      marker.test("에이전트\n이 컴퓨터의 에이전트\nMCP 연결"),
    ),
    true,
  );
  assert.equal(markers.every((marker) => marker.test("Loading local app shell")), false);
});

test("payload contract · briefing requires its rendered surface, including source-only sessions", () => {
  const payload = validPayload({
    href: "tauri://localhost/ko/changes/",
    bodyText: "Visible briefing content",
    markers: { mapNav: false, libraryNav: false, briefingSurface: true, briefingRepositoryControl: true },
  });
  assert.equal(validateWebviewVerifyPayload(payload, { expectedPath: "/ko/changes/" }), null);
  assert.match(validateWebviewVerifyPayload({ ...payload, markers: { ...payload.markers, briefingSurface: false } }, { expectedPath: "/ko/changes/" }), /briefing surface/);
  assert.match(validateWebviewVerifyPayload({ ...payload, bodyText: "Git·PR briefing", markers: { ...payload.markers, briefingRepositoryControl: false } }, { expectedPath: "/ko/changes/" }), /briefing.*control/);
  assert.match(validateWebviewVerifyPayload({ ...payload, bodyText: " " }, { expectedPath: "/ko/changes/" }), /body text was empty/);
  assert.match(validateWebviewVerifyPayload({ ...payload, href: "tauri://localhost/ko/agents/" }, { expectedPath: "/ko/changes/" }), /map navigation marker|expected/);
});

test("briefing probe requires the visible repository action in either repository state", () => {
  const probe = readFileSync(new URL("../../src-tauri/src/app_shell/webview_verify/dom_marker_probe.js", import.meta.url), "utf8");
  for (const repository of ["Choose repository", "ontology-atlas"]) {
    const dom = new JSDOM(`<main data-briefing-surface><header><h1>Briefing</h1><span>Prototype</span><button>${repository}</button><button data-testid="briefing-settings">Settings</button></header></main>`, { url: "https://localhost/ko/changes/", runScripts: "outside-only" });
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 100, height: 30 });
    Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
    const markers = () => JSON.parse(dom.window.eval(probe)).markers;
    assert.equal(markers().briefingRepositoryControl, true, repository);
    const button = dom.window.document.querySelector("main header button");
    button.disabled = true;
    assert.equal(markers().briefingRepositoryControl, false, repository);
    button.disabled = false;
    button.style.display = "none";
    assert.equal(markers().briefingRepositoryControl, false, repository);
    button.remove();
    assert.equal(markers().briefingRepositoryControl, false, repository);
    dom.window.close();
  }
});

test("navigation probe reports the rail's map and Library links, whatever a link elsewhere says", () => {
  const probe = readFileSync(new URL("../../src-tauri/src/app_shell/webview_verify/dom_marker_probe.js", import.meta.url), "utf8");
  const dom = new JSDOM('<nav><a href="/ko/topology/?focus=main">Map</a><a href="/ko/library/">Library</a></nav><main><a href="/ko/docs/">Ontology</a></main>', { url: "https://localhost/ko/topology/", runScripts: "outside-only" });
  Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  const markers = () => JSON.parse(dom.window.eval(probe)).markers;
  assert.equal(markers().mapNav, true);
  assert.equal(markers().libraryNav, true);
  dom.window.document.querySelector('nav a[href*="/topology"]').remove();
  assert.equal(markers().mapNav, false);
  assert.equal(markers().libraryNav, true);
  dom.window.close();
});

const translationKeys = (source, binding) =>
  [...source.matchAll(new RegExp(`\\b${binding}\\('([\\w.]+)'`, "g"))].map((match) => match[1]);

test("payload contract · topology markers match what the map's first screen draws in every catalogue locale", () => {
  const markers = webviewWorkbenchMarkersForPath("/en/topology/");
  assert.equal(markers.length, 2);
  assert.ok(CATALOGUE_LOCALES.length >= 4, `catalogue locales: ${CATALOGUE_LOCALES.join(", ")}`);
  for (const locale of CATALOGUE_LOCALES) {
    const hint = (key) => message(locale, "searchWidgets", `hint.${key}`);
    const index = (key) => message(locale, "topology", `index.${key}`);
    const rail = message(locale, "navRail", "map");
    const viewTrigger = `${hint("viewLabel")} ${hint("view3dChoice.flat")}`;
    const census = `85 ${index("censusConcepts")} · 194 ${index("censusRelations")} · 4 ${index("censusDomains")}`;
    for (const body of [`${rail}\n${viewTrigger}\n${index("label")}`, `${rail}\n${index("label")}\n${census}`]) {
      assert.equal(markers.every((marker) => marker.test(body)), true, `${locale}: ${JSON.stringify(body)}`);
    }
    assert.equal(
      markers.every((marker) => marker.test(`${rail}\n${index("label")}`)),
      false,
      `${locale}: the rail and the index heading alone are not a drawn map`,
    );
  }
});

test("payload contract · a blank or missing catalogue label is refused rather than matching any page", () => {
  assert.equal(markerText({ hint: { viewLabel: "View" } }, "hint.viewLabel", "en"), "View");
  for (const catalogue of [{ hint: { viewLabel: "" } }, { hint: { viewLabel: "  " } }, { hint: {} }, { hint: { viewLabel: 3 } }]) {
    assert.throws(() => markerText(catalogue, "hint.viewLabel", "messages/en/searchWidgets.json"), /has no text at hint\.viewLabel/);
  }
});

test("payload contract · no topology marker is met by a label only the closed View menu draws", () => {
  const [, mapContent] = webviewWorkbenchMarkersForPath("/en/topology/");
  const menuSource = readFileSync(new URL("../../src/widgets/search-hint/ui/View3dMenu.tsx", import.meta.url), "utf8");
  const menuKeys = [
    ...translationKeys(menuSource, "t").map((key) => ["searchWidgets", `hint.${key}`]),
    ...translationKeys(menuSource, "tControls").map((key) => ["topology", `controls.${key}`]),
  ];
  assert.ok(menuKeys.length >= 5, `View menu keys read: ${menuKeys.length}`);
  for (const locale of CATALOGUE_LOCALES) {
    for (const [namespace, keyPath] of menuKeys) {
      const label = message(locale, namespace, keyPath);
      assert.equal(typeof label, "string", `messages/${locale}/${namespace}.json ${keyPath}`);
      assert.equal(mapContent.test(label), false, `${locale} ${keyPath} (${JSON.stringify(label)}) is drawn only while the View menu is open`);
    }
  }
});

test("payload contract · a valid payload passes", () => {
  assert.equal(validateWebviewVerifyPayload(validPayload()), null);
});

test("payload contract accepts the installed shell's consolidated Library navigation", () => {
  const installedStyle = validPayload({
    href: "tauri://localhost/ko/projects/",
    markers: { mapNav: true, libraryNav: true },
  });
  const missingLibrary = validPayload({
    href: "tauri://localhost/ko/projects/",
    markers: { mapNav: true, libraryNav: false },
  });
  const navigationCases = [installedStyle, missingLibrary];
  assert.equal(navigationCases.length, 2, "the installed and missing-Library payload inventory must not be empty");
  assert.equal(validateWebviewVerifyPayload(navigationCases[0]), null);
  assert.match(validateWebviewVerifyPayload(navigationCases[1]), /Library navigation marker/);
});

test("payload contract accepts a rendered Library-only workbench without code destinations", () => {
  const payload = validPayload({
    href: "tauri://localhost/ko/library/",
    bodyText: "위키\n에이전트\nMCP\n기록\n이 폴더 안\n자료 4\n위키 5",
    markers: { mapNav: false, libraryNav: true, librarySurface: true },
  });
  assert.equal(validateWebviewVerifyPayload(payload, { expectedPath: "/ko/library/" }), null);
  for (const marker of ["libraryNav", "librarySurface"]) {
    assert.match(
      validateWebviewVerifyPayload({ ...payload, markers: { ...payload.markers, [marker]: false } }, { expectedPath: "/ko/library/" }),
      /Library surface and navigation/,
    );
  }
});

test("payload contract accepts the map's Documents view only with a rendered document or starter", () => {
  const documentsMarkers = {
    mapNav: true,
    libraryNav: true,
    mapDocumentsPanelVisible: true,
    mapDocumentsHeadingCount: 1,
  };
  const reader = validPayload({
    href: "tauri://localhost/ko/docs/",
    markers: {
      ...documentsMarkers,
      mapDocumentsContentState: "document-reader",
      mapDocumentsReaderVisible: true,
      mapDocumentsStarterVisible: false,
    },
  });
  const starter = validPayload({
    href: "tauri://localhost/ko/docs/",
    markers: {
      ...documentsMarkers,
      mapDocumentsContentState: "ontology-starter",
      mapDocumentsReaderVisible: false,
      mapDocumentsStarterVisible: true,
    },
  });
  assert.equal(validateWebviewVerifyPayload(reader), null);
  assert.equal(validateWebviewVerifyPayload(starter), null);

  const brokenConditions = [
    ["map navigation", { mapNav: false }],
    ["visible panel", { mapDocumentsPanelVisible: false }],
    ["page heading", { mapDocumentsHeadingCount: 0 }],
    ["rendered content", {
      mapDocumentsContentState: "",
      mapDocumentsReaderVisible: false,
      mapDocumentsStarterVisible: false,
    }],
    ["matching starter state", { mapDocumentsReaderVisible: true }],
  ];
  for (const [name, markerOverrides] of brokenConditions) {
    assert.ok(
      validateMapDocumentsEvidence({ ...starter.markers, ...markerOverrides }),
      `${name} must remain required`,
    );
  }
  assert.match(validateWebviewVerifyPayload({ ...reader, markers: { ...reader.markers, mapNav: false } }), /Documents view/);
});

test("payload contract · stops without the map canvas's pixel evidence", () => {
  assert.match(
    validateOntologyMapCanvasEvidence({ topologyMapEngine: "canvas-2d" }),
    /rendered pixels/,
  );
  assert.match(
    validateOntologyMapCanvasEvidence({ topologyMapEngine: "canvas-2d", ontologyMapCanvasInkPixels: 0 }),
    /rendered pixels/,
  );
  assert.equal(
    validateOntologyMapCanvasEvidence({ topologyMapEngine: "canvas-2d", ontologyMapCanvasInkPixels: 128 }),
    null,
  );
});

test("payload contract · rejects a malformed payload with a reason", () => {
  assert.match(validateWebviewVerifyPayload(null), /missing WebView verification payload/);
  assert.match(
    validateWebviewVerifyPayload(validPayload({ href: "https://example.com/" })),
    /tauri:\/\//,
  );
  assert.match(
    validateWebviewVerifyPayload(validPayload({ readyState: "loading" })),
    /readyState=loading/,
  );
  // On a locked display the map mounts after one animation frame, WebKit fires none for a hidden
  // document, and the run would fail on "marker missing" for a screen nobody saw. The hidden state
  // is named before any marker.
  assert.match(
    validateWebviewVerifyPayload(validPayload({ visibilityState: "hidden" })),
    /document is hidden.*display is locked/,
  );
  assert.equal(
    validateWebviewVerifyPayload(validPayload({ visibilityState: "visible" })),
    validateWebviewVerifyPayload(validPayload()),
  );
  assert.match(validateWebviewVerifyPayload(validPayload({ bodyText: "   " })), /body text was empty/);
  assert.match(
    validateWebviewVerifyPayload(validPayload({ bodyText: "lorem ipsum dolor" })),
    /workbench markers/,
  );
  // The "no markers at all" case bypasses the merge and is built directly.
  assert.match(
    validateWebviewVerifyPayload({ ...validPayload(), markers: null }),
    /structured markers/,
  );
});

test("payload contract · checks the route", () => {
  assert.equal(validateWebviewVerifyPayload(validPayload(), { expectedPath: "/ko/docs/" }), null);
  assert.match(
    validateWebviewVerifyPayload(validPayload(), { expectedPath: "/en/docs/" }),
    /route/i,
  );
});

test("payload contract · checks that the fixture vault is that vault", () => {
  const vault = "/tmp/atlas-fixture";
  // Blocks a different vault (or none) when a vault was requested — the accident
  // this guards against is claiming verification after reading the user's real
  // vault.
  assert.match(
    validateWebviewVerifyPayload(validPayload(), { expectedFixtureVault: vault }),
    /fixture vault/,
  );
  assert.match(
    validateWebviewVerifyPayload(
      validPayload({ markers: { verificationFixtureVaultError: "boom" } }),
      { expectedFixtureVault: vault },
    ),
    /fixture vault bootstrap failed/,
  );
  assert.equal(
    validateWebviewVerifyPayload(
      validPayload({ markers: { verificationFixtureVault: vault, verificationFixtureVaultError: "" } }),
      { expectedFixtureVault: vault },
    ),
    null,
  );
});

test("payload contract · a planted fixture the app did not grant is named as the cause", () => {
  const vault = "/tmp/Atlas Fixture/docs/ontology";
  const planted = validPayload({
    markers: { verificationFixtureVault: vault, verificationFixtureVaultError: "" },
  });
  const isolated = `${OWN_STORAGE}\n[ontology-atlas-window-verify] state_plugin=disabled`;
  const check = (grantLines) =>
    validateWebviewVerifyPayload(planted, {
      expectedFixtureVault: vault,
      launchStdout: [isolated, ...grantLines].join("\n"),
    });

  assert.equal(check([`[ontology-atlas-verify-vault] root=/private${vault} granted=true`]), null);
  // No grant makes the map route fall back to first run; the verdict must name the grant, not the route.
  assert.match(check([]), /never reported granting the fixture vault/);
  assert.match(
    check([
      `[ontology-atlas-verify-vault] root=/private${vault} granted=true`,
      "[ontology-atlas-verify-vault] root=/Users/me granted=false reason=vault-root-rejected:home-directory",
    ]),
    /refused the fixture vault.*home-directory/,
  );
});

test("payload contract · measures the WebView size bounds", () => {
  assert.match(
    validateWebviewVerifyPayload(validPayload({ width: 900, height: 600 }), {
      minWebviewSize: { width: 1400, height: 860 },
    }),
    /viewport was 900x600, expected at least 1400x860/,
  );
  assert.equal(
    validateWebviewVerifyPayload(validPayload(), { minWebviewSize: { width: 1400, height: 860 } }),
    null,
  );
  assert.match(
    validateWebviewVerifyPayload(validPayload({ width: 2000, height: 1400 }), {
      maxWebviewSize: { width: 1100, height: 800 },
    }),
    /viewport was 2000x1400/,
  );
});

test("payload contract · a checked window that keeps no storage of its own fails the run", () => {
  assert.equal(validateStorageIsolation(OWN_STORAGE), null);
  for (const stdout of ["", "noise", OWN_STORAGE.replace("windows=1", "windows=0")]) {
    assert.match(validateStorageIsolation(stdout), /the person's own folder list/);
    assert.match(validateWebviewVerifyPayload(validPayload(), { launchStdout: stdout }), /the person's own folder list/);
  }
});

test("payload contract · window-state plugin isolation is observed, not assumed", () => {
  const disabledLine = "[ontology-atlas-window-verify] state_plugin=disabled";
  const enabledLine = "[ontology-atlas-window-verify] state_plugin=enabled";
  // Pass: the app said it dropped the plugin for this verify launch.
  assert.equal(
    validateWindowStatePluginIsolation(`noise\n${disabledLine}\nmore noise`),
    null,
  );
  // Fail: the plugin ran — the run may have consumed and overwritten the owner's
  // saved window geometry, so its size verdict is worthless. The message must say
  // that, not merely "unexpected value".
  const enabledMessage = validateWindowStatePluginIsolation(`noise\n${enabledLine}`);
  assert.match(enabledMessage, /state_plugin=enabled/);
  assert.match(enabledMessage, /window geometry/);
  // Fail: silence. A launch that never reports the marker is indistinguishable
  // from a build where the marker — and the guard behind it — was deleted.
  const absentMessage = validateWindowStatePluginIsolation("noise only\nno marker here");
  assert.match(absentMessage, /state_plugin/);
  assert.match(absentMessage, /window geometry/);
});

test("payload contract · launch stdout wires the isolation verdict into the payload contract", () => {
  // The option is opt-in: callers without a launch stream (browser-side reuse of the
  // contract) keep today's verdicts, which the other tests in this file pin.
  assert.equal(
    validateWebviewVerifyPayload(validPayload(), {
      launchStdout: `${OWN_STORAGE}\n[ontology-atlas-window-verify] state_plugin=disabled`,
    }),
    null,
  );
  assert.match(
    validateWebviewVerifyPayload(validPayload(), {
      launchStdout: `${OWN_STORAGE}\n[ontology-atlas-window-verify] state_plugin=enabled`,
    }),
    /state_plugin=enabled/,
  );
  // An empty capture counts as launched-with-env but unobserved — it must fail.
  assert.match(
    validateWebviewVerifyPayload(validPayload(), { launchStdout: OWN_STORAGE }),
    /never reported the window-state plugin marker/,
  );
});

test("payload contract · confirms reduced motion when it is required", () => {
  const message = validateWebviewVerifyPayload(validPayload(), {
    requireWebviewReducedMotion: true,
  });
  assert.equal(typeof message, "string", "the reduced-motion requirement checks nothing");
  assert.match(message, /reduced/i);
});

test("payload contract · reads nested JSON back unchanged", () => {
  const payload = validPayload({ markers: { mapNav: true, nested: { a: [1, 2, { b: "c" }] } } });
  const stdout = `noise\n[ontology-atlas-webview-verify] ${JSON.stringify(JSON.stringify(payload))}\nmore noise\n`;
  assert.deepEqual(parseWebviewVerifyPayload(stdout), payload);
});

test("payload contract · topology routes require the ontology-map engine", () => {
  // Differential: the same map payload passes with the map's engine and fails with any
  // other or none, the retired "v2" name among them, so the failure belongs to the
  // engine requirement alone.
  const mapPayload = (engine) =>
    validPayload({
      href: "tauri://localhost/en/topology/",
      markers: {
        ...(engine === undefined ? {} : { topologyMapEngine: engine }),
        ontologyMapCanvasInkPixels: 128,
        topologyStagePanClickCancelPx: 7,
      },
    });
  assert.equal(validateWebviewVerifyPayload(mapPayload(ONTOLOGY_MAP_ENGINE)), null);
  for (const engine of [undefined, "", "canvas", "sigma", "v2"]) {
    assert.equal(typeof validateWebviewVerifyPayload(mapPayload(engine)), "string", String(engine));
  }
  // The map's own requirements stay alive behind the engine gate.
  assert.equal(
    typeof validateWebviewVerifyPayload(
      validPayload({ href: "tauri://localhost/en/topology/", markers: { topologyMapEngine: "canvas-2d" } }),
    ),
    "string",
  );
});

test("payload contract · the engine it requires is the one the map and the app's probe name", () => {
  // The map renamed its engine once and this contract kept the old name: every installed-app run
  // on Windows failed and the macOS canvas proof was skipped. Both other copies are read here.
  const map = readFileSync("src/widgets/ontology-map/ui/OntologyMap.tsx", "utf8");
  const probe = readFileSync("src-tauri/src/app_shell/webview_verify/dom_marker_probe.js", "utf8");
  assert.match(map, new RegExp(`data-map-engine="${ONTOLOGY_MAP_ENGINE}"`));
  assert.match(probe, new RegExp(`topologyMapEngine !== "${ONTOLOGY_MAP_ENGINE}"`));
});

test("workbench markers follow an injected four-locale list", () => {
  const locales = ["en", "ja", "ko", "zh"];
  for (const locale of locales) {
    const markers = webviewWorkbenchMarkersForPath(`/${locale}/library/`, locales);
    assert.notEqual(markers, WEBVIEW_WORKBENCH_MARKERS, locale);
    const briefingMarkers = webviewWorkbenchMarkersForPath(`/${locale}/changes/`, locales);
    assert.ok(briefingMarkers.length > 0, locale);
    assert.notEqual(briefingMarkers, WEBVIEW_WORKBENCH_MARKERS, locale);
    assert.equal(briefingMarkers.every((marker) => marker.test(" ")), false, locale);
  }
  assert.equal(webviewWorkbenchMarkersForPath("/ja/library/", ["en", "ko"]), WEBVIEW_WORKBENCH_MARKERS);
});

test("the map is told by its view's name, with or without the label a narrow toolbar folds", () => {
  const isTheMap = (bodyText) => webviewWorkbenchMarkersForPath("/en/topology/").every((marker) => marker.test(bodyText));
  assert.ok(isTheMap("Map\nView Flat\n139"));
  assert.ok(isTheMap("Map\n\nontology\n\n\nFlat\n\n\n139\n\nCONCEPTS\n"));
  assert.ok(isTheMap("Map\n85 concepts · 194 relations · 4 domains"));
  assert.equal(isTheMap("Map\nHarness\nWiki\nFlat fees\n"), false);
});
