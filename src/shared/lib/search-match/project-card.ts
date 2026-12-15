import type { ProjectCard } from "@/shared/lib/open-vault/open-vault-protocol";

/** The project fields a project ranking reads. */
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
}

/** One project as `rankOpenVaultProjects` sends it; an invalid date is sent as none. */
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
  };
}
