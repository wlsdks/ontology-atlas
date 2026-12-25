import { routing } from '@/i18n/routing';
import { destinationAt, type RailDestinationId } from '@/shared/config/destinations';

/** The destination an address lights, for the rail and every other surface. A redirect that lights none matches nothing. */
export function resolveActiveNavDestination(pathname: string): RailDestinationId | null {
  return destinationAt(stripLocalePrefix(pathname || "/"));
}

/** All projects belongs to no folder, so it stands whichever is open, while one opens, and with none. */
export function isAllProjectsRoute(pathname: string): boolean {
  return stripLocalePrefix(pathname || "/").startsWith("/all-projects");
}

/**
 * Whether the address draws the map's canvas. Map's Documents view (`/docs`) and All projects share the
 * Map destination but not the canvas, so arriving there is a screen change, not a map arrival.
 */
export function isMapCanvasRoute(pathname: string): boolean {
  return resolveActiveNavDestination(pathname) === "map" && !isAllProjectsRoute(pathname) && !stripLocalePrefix(pathname || "/").startsWith("/docs");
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
