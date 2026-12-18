import type { Project } from "@/entities/project";

export interface SubscribeUpdate<Row extends Project> {
  next: Row | null;
  related: Row[];
}

/**
 * Updates only when the slug is found, or a list without it collapses the static page's initial
 * project to "not found" right after hydration.
 */
export function resolveSubscribeUpdate<Row extends Project>(latest: Row[], slug: string): SubscribeUpdate<Row> {
  const next = latest.find((p) => p.slug === slug) ?? null;
  return { next, related: latest };
}
