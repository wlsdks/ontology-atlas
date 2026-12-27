import { readdirSync, readFileSync } from "node:fs";

export const WEBVIEW_VERIFY_ENV = "ONTOLOGY_ATLAS_VERIFY_WEBVIEW";

export const WEBVIEW_VERIFY_ROUTE_ENV = "ONTOLOGY_ATLAS_VERIFY_ROUTE";

export const WEBVIEW_VERIFY_VAULT_ENV = "ONTOLOGY_ATLAS_VERIFY_VAULT";





export const WEBVIEW_VERIFY_AI_SETTINGS_ENV = "ONTOLOGY_ATLAS_VERIFY_AI_SETTINGS";

export const WEBVIEW_VERIFY_AI_BASE_URL_ENV = "ONTOLOGY_ATLAS_VERIFY_AI_BASE_URL";

export const WEBVIEW_VERIFY_WINDOW_SIZE_ENV = "ONTOLOGY_ATLAS_VERIFY_WINDOW_SIZE";

export const WEBVIEW_VERIFY_PREFIX = "[ontology-atlas-webview-verify] ";

export const WEBVIEW_VERIFY_TIMEOUT_MS = 15000;

export const GRACEFUL_QUIT_COMMAND_TIMEOUT_MS = 1200;

export const STALE_PROCESS_EXIT_TIMEOUT_MS = 6000;

export const STALE_PROCESS_POLL_MS = 200;

export const ACCESSIBILITY_WINDOW_TIMEOUT_MS = 3000;

export const ACCESSIBILITY_TEXT_TIMEOUT_MS = 7000;

export const ACCESSIBILITY_TEXT_MAX_DEPTH = 8;

export const ACCESSIBILITY_TEXT_MAX_CHILDREN_PER_NODE = 80;

export const VISUAL_EVIDENCE_MIN_NON_DARK_RATIO = 0.001;

export const VISUAL_EVIDENCE_MIN_LUMA_SPREAD = 8;

const WEBVIEW_AGENTS_WORKBENCH_MARKERS = [
  /에이전트|Agents/,
  /이 컴퓨터의 에이전트|MCP 연결|Agents on this computer|MCP connection/,
];

/*
 * The generic markers are the map's, so MCP gets two route-owned, user-visible strings: the
 * destination's own title, and either tab name in either locale.
 */
const WEBVIEW_MCP_WORKBENCH_MARKERS = [
  /MCP/,
  // The payload carries only the first few hundred characters of the body, and the tab strip's
  // labels arrive uppercase through CSS text-transform, so the route is recognised by its own
  // lede sentence with the tab words as a fallback.
  /through an MCP server|MCP 서버로 이 폴더를|Connect this folder to an agent|에이전트에 이 폴더 연결|MCP servers|MCP 서버|このフォルダをエージェントに接続|将此文件夹连接到智能体/i,
];

/*
 * The Library needs its own pair for the same reason: a new route must not repeat map copy to satisfy
 * a launch gate. Both are route-owned and user-visible in either locale: the destination's name, and
 * the eyebrow or one of the two section headers it always draws.
 */
const WEBVIEW_LIBRARY_WORKBENCH_MARKERS = [
  /Wiki|위키/,
  /In this folder|이 폴더 안|Sources|자료|Wiki|위키/i,
];

const MESSAGES_DIR = new URL("../../../messages/", import.meta.url);

const catalogueLocales = () =>
  readdirSync(MESSAGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

/** The catalogue's text at `keyPath`; a missing or blank value would make a marker match any page. */
export function markerText(catalogue, keyPath, where) {
  const value = keyPath.split(".").reduce((node, key) => node?.[key], catalogue);
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${where} has no text at ${keyPath}`);
  return value;
}

const catalogueText = (locale, namespace, keyPath) =>
  markerText(
    JSON.parse(readFileSync(new URL(`${locale}/${namespace}.json`, MESSAGES_DIR), "utf8")),
    keyPath,
    `messages/${locale}/${namespace}.json`,
  );

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const anyLocale = (namespace, keyPath) =>
  catalogueLocales().map((locale) => escapeRegExp(catalogueText(locale, namespace, keyPath))).join("|");

/** What every screen with the rail draws, for a route without markers of its own: its map and wiki labels. */
export const WEBVIEW_WORKBENCH_MARKERS = [new RegExp(anyLocale("navRail", "map")), new RegExp(anyLocale("navRail", "library"))];

/*
 * Read from the catalogue the screen renders, so a reworded label moves the gate with it. The probe
 * keeps the body's first 240 characters, so the second marker names what the map always draws there,
 * outside any closed menu: the View menu's trigger (the current view's name, after its label where the
 * toolbar has room for it) or the index's census line ("85 concepts · 194 relations · 4 domains").
 */
const MAP_VIEW_NAMES = ["flat", "hex", "coupling"].map((view) => anyLocale("searchWidgets", `hint.view3dChoice.${view}`)).join("|");

const WEBVIEW_TOPOLOGY_WORKBENCH_MARKERS = [
  new RegExp(anyLocale("navRail", "map")),
  new RegExp(
    `^(?:(?:${anyLocale("searchWidgets", "hint.viewLabel")}) )?(?:${MAP_VIEW_NAMES})$` +
      `|\\d+ (?:${anyLocale("topology", "index.censusConcepts")}) · \\d+ (?:${anyLocale("topology", "index.censusRelations")})`,
    "m",
  ),
];

/**
 * The verifier can open any packaged route. Do not make non-topology routes
 * repeat map copy merely to satisfy a launch gate; require two route-owned,
 * user-visible markers instead.
 */
export function webviewWorkbenchMarkersForPath(expectedPath = null, locales = null) {
  if (typeof expectedPath === "string") {
    const pathname = new URL(expectedPath, "tauri://localhost/").pathname;
    const prefix = locales ? `(?:${locales.join("|")})` : "[a-z]{2}";
    const routeIs = (route) => new RegExp(`/${prefix}/${route}/?$`).test(pathname);
    if (routeIs("agents")) {
      return WEBVIEW_AGENTS_WORKBENCH_MARKERS;
    }
    if (routeIs("changes")) {
      return [/\S/];
    }
    if (routeIs("mcp")) {
      return WEBVIEW_MCP_WORKBENCH_MARKERS;
    }
    if (routeIs("library")) {
      return WEBVIEW_LIBRARY_WORKBENCH_MARKERS;
    }
    if (routeIs("topology")) {
      return WEBVIEW_TOPOLOGY_WORKBENCH_MARKERS;
    }
  }
  return WEBVIEW_WORKBENCH_MARKERS;
}


export function normalizeTopologySelectedParam(value) {
  if (typeof value !== "string" || value.trim().length === 0) return "";
  return value.trim();
}


export function webviewVerifyEnvPatch({
  requireWebviewRoute = null,
  webviewFixtureVaultPath = null,
  verifyAiSettings = false,
  aiSettingsBaseUrl = null,
  webviewWindowSize = null,
} = {}) {
  return {
    [WEBVIEW_VERIFY_ENV]: "1",
    ...(requireWebviewRoute ? { [WEBVIEW_VERIFY_ROUTE_ENV]: requireWebviewRoute } : {}),
    ...(webviewFixtureVaultPath
      ? { [WEBVIEW_VERIFY_VAULT_ENV]: webviewFixtureVaultPath }
      : {}),
    ...(verifyAiSettings ? { [WEBVIEW_VERIFY_AI_SETTINGS_ENV]: "1" } : {}),
    // **The verifier decides the address.** If the app backfills a default, "what was
    // actually typed and pressed" is decided in two places and the field comparison stops
    // being a comparison.
    ...(verifyAiSettings && aiSettingsBaseUrl
      ? { [WEBVIEW_VERIFY_AI_BASE_URL_ENV]: aiSettingsBaseUrl }
      : {}),
    ...(webviewWindowSize
      ? {
          [WEBVIEW_VERIFY_WINDOW_SIZE_ENV]: `${webviewWindowSize.width}x${webviewWindowSize.height}`,
        }
      : {}),
  };
}
