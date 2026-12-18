import type { Project } from '@/entities/project';
import type { FolderProjectRow } from '@/shared/lib/open-vault/open-vault-protocol';

/** A project of the open folder, and the note it is drawn from: a note may name its project otherwise. */
export interface FolderProject extends Project {
  noteSlug: string;
}

const dateOf = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms));

/** A project as screens read it, made from the row Rust sent for its note: no field is derived here. */
export function projectOfRow(row: FolderProjectRow): FolderProject {
  const startedAt = dateOf(row.timeline?.startedAt);
  const launchedAt = dateOf(row.timeline?.launchedAt);
  return {
    slug: row.slug,
    noteSlug: row.source,
    name: row.name,
    displayNames: row.displayNames,
    category: row.category,
    status: row.status,
    description: row.description,
    detail: row.detail,
    tags: row.tags,
    stack: row.stack,
    links: [],
    dependencies: row.dependencies,
    owner: row.owner,
    icon: row.icon,
    screenshots: [],
    timeline: startedAt || launchedAt ? { ...(startedAt ? { startedAt } : {}), ...(launchedAt ? { launchedAt } : {}) } : undefined,
    isHub: row.isHub,
    position: row.position,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

