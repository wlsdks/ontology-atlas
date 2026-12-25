/**
 * What the projects that are open together are called, for a place that must name one and is told a folder alone. One in which a
 * map stands is named by the project, whose folder a person knows, and not by the map's.
 */
let names: ReadonlyMap<string, string> = new Map();

export function tellOpenProjectNames(next: ReadonlyMap<string, string>): void {
  names = next;
}

/** The project at `folder` or around it, the inner one of two; `null` where none is open there. */
export function openProjectNameAt(folder: string | null | undefined): string | null {
  if (!folder) return null;
  const at = [...names.keys()].filter((path) => folder === path || folder.startsWith(`${path}${path.includes('\\') ? '\\' : '/'}`));
  const inner = at.reduce((one, path) => (path.length > one.length ? path : one), '');
  return names.get(inner) ?? null;
}
