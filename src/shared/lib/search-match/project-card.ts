import type { ProjectCard } from "@/shared/lib/open-vault/open-vault-protocol";

/** The project fields a project ranking reads; `isHub` only a palette's layer filter does. */
export interface RankedProjectFields {
  slug: string;
  name: string;
  nameEn?: string;
  displayNames?: Readonly<Record<string, string>>;
  description?: string;
  tags: readonly string[];
  stack: readonly string[];
  category?: string;
  updatedAt: Date;
  isHub?: boolean;
}

/** One project as the folder's snapshot carries it; an invalid date is sent as none. */
export function projectCardOf(project: RankedProjectFields): ProjectCard {
  const updatedAtMs = project.updatedAt.getTime();
  return {
    slug: project.slug,
    name: project.name,
    ...(project.nameEn !== undefined ? { nameEn: project.nameEn } : {}),
    displayNames: Object.values(project.displayNames ?? {}),
    ...(project.description !== undefined ? { description: project.description } : {}),
    tags: [...project.tags],
    stack: [...project.stack],
    ...(project.category !== undefined ? { category: project.category } : {}),
    ...(Number.isFinite(updatedAtMs) ? { updatedAtMs } : {}),
    // An undefined isHub counts as not a hub: only explicit frontmatter makes one.
    isHub: Boolean(project.isHub),
  };
}
