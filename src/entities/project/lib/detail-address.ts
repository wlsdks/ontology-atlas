import type { AppAddress } from "@/shared/lib/navigation/app-address";

const PROJECT_FALLBACK_PATH = "/project/fallback/";

export interface ProjectFallbackRoute {
  mode: "detail" | "edit";
  slug: string;
  returnTo: string | undefined;
  savedNotice: boolean;
}

interface ProjectEditAddressOptions {
  returnTo?: string;
  savedNotice?: boolean;
}

/** The query of the one page that opens any project, a local slug static export never saw included. */
function projectFallbackSearch(
  slug: string,
  options: {
    mode?: ProjectFallbackRoute["mode"];
    returnTo?: string;
    savedNotice?: boolean;
  } = {},
): Record<string, string> {
  const search: Record<string, string> = { slug };
  if (options.mode === "edit") search.mode = "edit";
  if (options.returnTo) search.returnTo = options.returnTo;
  if (options.savedNotice) search.saved = "1";
  return search;
}

/** The project's detail page, through the query-addressed fallback route. */
export function projectDetailAddress(slug: string): AppAddress {
  return { to: "/$locale/project/fallback/", search: projectFallbackSearch(slug) };
}

/** The address a copied link carries: absolute, with the language and the site's base path. */
export function buildProjectRuntimeDetailUrl(
  origin: string,
  slug: string,
  options: { locale?: string; basePath?: string } = {},
): string {
  const basePath = options.basePath
    ? `/${options.basePath.replace(/^\/+|\/+$/g, "")}`
    : "";
  const locale = options.locale
    ? `/${encodeURIComponent(options.locale.replace(/^\/+|\/+$/g, ""))}`
    : "";
  const query = new URLSearchParams(projectFallbackSearch(slug)).toString();
  return new URL(`${basePath}${locale}${PROJECT_FALLBACK_PATH}?${query}`, origin).toString();
}

export function projectEditAddress(
  slug: string,
  options: ProjectEditAddressOptions = {},
): AppAddress {
  return {
    to: "/$locale/project/fallback/",
    search: projectFallbackSearch(slug, {
      mode: "edit",
      returnTo: options.returnTo,
      savedNotice: options.savedNotice,
    }),
  };
}

/** Reads the fallback address's query into one state; a query that names no project returns to the list. */
export function resolveProjectFallbackRoute(
  search: string,
): ProjectFallbackRoute | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const slug = params.get("slug");
  if (!slug || slug === "fallback") return null;

  return {
    mode: params.get("mode") === "edit" ? "edit" : "detail",
    slug,
    returnTo: params.get("returnTo") ?? undefined,
    savedNotice: params.get("saved") === "1",
  };
}
