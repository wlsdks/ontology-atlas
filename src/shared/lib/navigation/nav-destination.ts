import { routing } from '@/i18n/routing';

export type AppNavDestinationId =
  | "today"
  | "organizationMap"
  | "flow"
  | "organization"
  | "measures"
  | "deliverables"
  | "map"
  | "architecture"
  | "docs"
  | "library"
  | "unknowns"
  | "automations"
  | "projects"
  | "agents"
  | "mcp"
  | "git"
  | "changes"
  | "workStatus";

/**
 * `AppNavRail` and `BottomTabBar` must agree on the active destination. `/ontology/edit` and
 * `/ontology/studio` fold into `map`; other redirects match nothing.
 */
export function resolveActiveNavDestination(pathname: string): AppNavDestinationId | null {
  const path = stripLocalePrefix(pathname || "/");
  if (path.startsWith("/ontology/edit") || path.startsWith("/ontology/studio"))
    return "map";
  if (path.startsWith("/architecture")) return "architecture";
  if (path.startsWith("/git")) return "git";
  if (path.startsWith("/changes")) return "changes";
  if (path.startsWith("/work-status")) return "workStatus";
  if (path.startsWith("/agents")) return "agents";
  if (path.startsWith("/mcp")) return "mcp";
  if (path.startsWith("/library")) return "library";
  if (path.startsWith("/unknowns")) return "unknowns";
  if (path.startsWith("/today")) return "today";
  if (path.startsWith("/organization-map")) return "organizationMap";
  if (path.startsWith("/organization")) return "organization";
  if (path.startsWith("/flow")) return "flow";
  if (path.startsWith("/measures")) return "measures";
  if (path.startsWith("/deliverables")) return "deliverables";
  if (path.startsWith("/automations")) return "automations";
  if (path.startsWith("/docs")) return "map";
  if (path.startsWith("/projects") || path.startsWith("/project/")) return "projects";
  if (path === "/" || path.startsWith("/topology")) return "map";
  return null;
}

/**
 * Whether the address draws the map's canvas. Map's Documents view (`/docs`) shares the Map
 * destination but not the canvas, so arriving there is a screen change, not a map arrival.
 */
export function isMapCanvasRoute(pathname: string): boolean {
  return resolveActiveNavDestination(pathname) === "map" && !stripLocalePrefix(pathname || "/").startsWith("/docs");
}

/**
 * Routes that are website pages by path alone. `/` is absent because the installed app opens its
 * work entry there. A new website page needs a line here, or that screen wears
 * the workbench rail.
 */
const GATEWAY_ROUTE_PREFIXES = ["/overview", "/download", "/guide", "/changelog", "/sample"] as const;

/**
 * A gateway route does not wear the workbench chrome (the left rail): workbench destinations in
 * front of a visitor who opened nothing are doors they cannot walk through. The shell decides this,
 * not each page, so the next gateway surface cannot forget it.
 */
export function isGatewayRoute(pathname: string): boolean {
  const path = stripLocalePrefix(pathname || "/");
  return GATEWAY_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** `/ko/foo` → `/foo`, so route matching never trips over a locale prefix. */
export function stripLocalePrefix(
  pathname: string,
  locales: readonly string[] = routing.locales,
): string {
  for (const locale of locales) {
    const prefix = `/${locale}`;
    if (pathname === prefix) return "/";
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  }
  return pathname || "/";
}

/**
 * Whether going to `href` keeps the screen at `currentPathname`: only the query or hash differ.
 * Either side may carry a locale prefix or a trailing slash.
 */
export function keepsRoute(href: string, currentPathname: string): boolean {
  if (href.startsWith("?") || href.startsWith("#")) return true;
  return routePath(href) === routePath(currentPathname);
}

function routePath(href: string): string {
  const path = stripLocalePrefix(href.split(/[?#]/, 1)[0] || "/");
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
