/*
 * The project whose page was opened last, per open folder, for this app session only. It is a
 * navigation memory, not vault data, so it never reaches storage or the URL.
 */
const selectedSlugByScope = new Map<string, string>();
const listeners = new Set<() => void>();

export function recordSelectedProject(scope: string, slug: string): void {
  if (selectedSlugByScope.get(scope) === slug) return;
  selectedSlugByScope.set(scope, slug);
  for (const listener of listeners) listener();
}

export function readSelectedProject(scope: string): string | null {
  return selectedSlugByScope.get(scope) ?? null;
}

export function subscribeSelectedProject(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The recorded project while the folder still has it, else the only project, else null. */
export function resolveSelectedProjectSlug(recorded: string | null, projects: readonly { slug: string }[]): string | null {
  if (recorded !== null && projects.some((project) => project.slug === recorded)) return recorded;
  return projects.length === 1 ? projects[0]!.slug : null;
}
