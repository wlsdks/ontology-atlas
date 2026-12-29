/**
 * Adding a route means adding it here; the audited-route-coverage contract test
 * fails on unclassified routes. A route left out is recorded as excluded with a reason.
 */

/**
 * The URLs the ratchets actually open, in a plain browser. A workbench address there is the page that
 * says the app is needed (`app-only-page`), the same page at every one of them, so the ratchets
 * measure that page, not the screen behind it; the installed app's screens are measured on the faked
 * app runtime by the specs that install it. `/ko/` is the website's entry and lands on the download
 * page. `what-is-atlas` is emitted by `src/views/gateway-doc/model/guide-pages.ts`, so it always exists.
 */
export const AUDITED_ROUTES = [
  "/ko/",
  "/ko/topology/",
  "/ko/architecture/",
  "/ko/docs/",
  "/ko/projects/",
  "/ko/project/new/",
  "/ko/project/fallback/",
  "/ko/git/",
  "/ko/changes/",
  "/ko/work-status/",
  "/ko/this-computer/",
  "/ko/tickets/",
  "/ko/for-you/",
  "/ko/agents/",
  "/ko/agents/?tab=mcp",
  "/ko/agents/?tab=models",
  "/ko/my-constellation/",
  "/ko/library/",
  "/ko/changes/?view=unverified",
  "/ko/organization/",
  "/ko/flow/",
  "/ko/measures/",
  "/ko/teach/",
  "/ko/today/",
  "/ko/deliverables/",
  "/ko/automations/",
  "/ko/overview/",
  "/ko/download/",
  "/ko/guide/",
  "/ko/guide/what-is-atlas/",
  "/ko/changelog/",
  // Only the root `app/not-found.tsx` renders under static export; both URLs stay in case the
  // locale file's not-found wiring returns.
  "/ko/this-route-does-not-exist/",
  "/this-route-does-not-exist/",
] as const;

/**
 * The pages only the website serves. The app's route tree has none of them (`docs/ARCHITECTURE.md`), so the
 * app answers both with its not-found screen, which `/ko/this-route-does-not-exist/` already measures;
 * the specs that measure the app's screens leave them out.
 */
export const WEBSITE_ONLY_ROUTES: readonly string[] = ["/ko/overview/", "/ko/download/"];

/** `AUDITED_ROUTES` as the app opens them: every one but the website's own pages. */
export const APP_AUDITED_ROUTES = AUDITED_ROUTES.filter((route) => !WEBSITE_ONLY_ROUTES.includes(route));

/**
 * The FDE screens. A code folder sends these addresses to its map, so the app specs measure them in
 * an organization folder (`design-audits/organization-audit-window.ts`).
 */
export const ORGANIZATION_ROUTES: readonly string[] = ["/ko/teach/", "/ko/organization/", "/ko/flow/", "/ko/measures/", "/ko/today/", "/ko/deliverables/"];

/** `APP_AUDITED_ROUTES` that open in a code folder. */
export const CODE_FOLDER_ROUTES = APP_AUDITED_ROUTES.filter((route) => !ORGANIZATION_ROUTES.includes(route));

/**
 * **Routes deliberately not measured, with the reason.**
 *
 * The key is the route pattern relative to `app/[locale]/` (the contract test above
 * matches on this key).
 */
export const EXCLUDED_ROUTES: Readonly<Record<string, string>> = {
  // Redirects have no screen of their own; opening one would measure the destination twice.
  "/ontology": "리다이렉트 → /topology?index=expanded — 목적지를 이미 잰다",
  "/ontology/edit": "호환 리다이렉트 → /topology contextual workbench — 목적지와 편집 상태를 이미 잰다",
  "/ontology/studio": "호환 리다이렉트 → /topology contextual workbench — 자기 화면이 없다",
  "/mcp": "호환 리다이렉트 → /agents/?tab=mcp — 목적지를 이미 잰다",
  "/unknowns": "Compatibility redirect to /changes/?view=unverified, which is already measured",
  "/ontology/insights": "Compatibility redirect to /topology, /library or /architecture; every target is already measured",
  // The ratchets open a codebase folder, where this address is the not-found screen they already measure.
  "/organization-map": "Shown only in an organization folder, which the ratchets cannot open yet; its journey covers keyboard reach, and contrast and axe on it are not measured",
  "/atlas-hand": "In no build people get yet: the stand-in for the app has no hand, so the address leads to /agents; contrast and axe on it are not measured",
  "/all-projects": "In no build people get yet: without its switch the address leads to /topology, which is already measured",
};
