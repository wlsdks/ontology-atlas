/**
 * Maps Project ↔ vault frontmatter. The frontmatter parser has no inline objects, so `position`
 * is split into `positionX` / `positionY`.
 */

import type { Project, ProjectInput } from '@/entities/project';

/** Starter display names from `templates/starter-vault/`; only these follow a rename, never a user's own. */
const STARTER_PROJECT_DISPLAY_VALUES: ReadonlySet<string> = new Set([
  '내 프로젝트',
  'My project',
]);

/** The starter body summary, treated as unfilled so quick edit shows a placeholder. */
const STARTER_PROJECT_DESCRIPTION_MARKERS: readonly string[] = [
  'Write a one- or two-line summary of your project here',
  '프로젝트를 한두 줄로 요약',
];

export function isStarterProjectDescription(
  description: string | null | undefined,
): boolean {
  if (!description) return false;
  const trimmed = description.trim();
  return STARTER_PROJECT_DESCRIPTION_MARKERS.some((marker) =>
    trimmed.startsWith(marker),
  );
}

export function buildStarterDisplaySync(
  existingFrontmatter: Record<string, unknown>,
  newName: string,
): Record<string, string> {
  const trimmed = newName.trim();
  if (!trimmed) return {};
  const updates: Record<string, string> = {};
  for (const [key, value] of Object.entries(existingFrontmatter)) {
    if (!/^display_[a-z]{2}$/.test(key)) continue;
    if (typeof value !== 'string') continue;
    if (STARTER_PROJECT_DISPLAY_VALUES.has(value.trim())) {
      updates[key] = trimmed;
    }
  }
  return updates;
}

export interface ProjectFrontmatterShape {
  slug: string;
  name: string;
  // Optional so both `Project` (vault-honest) and `ProjectInput` (required) assign.
  category?: string;
  status?: string;
  description?: string;
  tags?: string[];
  stack?: string[];
  dependencies?: string[];
  owner?: string;
  icon?: string;
  isHub?: boolean;
  timeline?: { startedAt?: Date; launchedAt?: Date };
  position?: { x: number; y: number };
}

// Proves only that FM fields exist on `Project`; a new `Project` field needs its own serialization.
type _ProjectAssignable = Project extends ProjectFrontmatterShape ? true : false;
type _ProjectInputAssignable = ProjectInput extends ProjectFrontmatterShape ? true : false;
const _projectCheck: _ProjectAssignable = true;
const _projectInputCheck: _ProjectInputAssignable = true;
void _projectCheck;
void _projectInputCheck;

const dayOf = (moment: Date | undefined): string => moment?.toISOString().slice(0, 10) ?? '';

/** The keys a new project's file states; an empty value states none. */
export function projectToFrontmatter(
  project: ProjectFrontmatterShape,
): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  out.kind = 'project';
  out.name = project.name;
  out.slug = project.slug;
  if (project.category) out.category = project.category;
  if (project.status) out.status = project.status;
  if (project.description?.trim()) out.description = project.description;
  if (project.tags && project.tags.length > 0) out.tags = project.tags;
  if (project.stack && project.stack.length > 0) out.stack = project.stack;
  if (project.dependencies && project.dependencies.length > 0) {
    out.dependencies = project.dependencies;
  }
  if (project.owner?.trim()) out.owner = project.owner;
  if (project.icon?.trim()) out.icon = project.icon;
  if (project.isHub) out.isHub = true;
  const startedAt = dayOf(project.timeline?.startedAt);
  if (startedAt) out.startedAt = startedAt;
  const launchedAt = dayOf(project.timeline?.launchedAt);
  if (launchedAt) out.launchedAt = launchedAt;
  if (project.position) {
    out.positionX = project.position.x;
    out.positionY = project.position.y;
  }
  return out;
}

/**
 * What a full edit changes in a project's file, beside its names: `null` takes the key out. `shown` is
 * the file as the form showed it, so a key nobody touched keeps the file's own spelling.
 */
export function projectKeyChanges(
  shown: ProjectFrontmatterShape,
  edited: ProjectFrontmatterShape,
): Record<string, string | number | boolean | string[] | null> {
  const before = projectToFrontmatter(shown);
  const after = projectToFrontmatter(edited);
  // The form shows a list as one line, so an item with a comma in it comes back as two.
  const asShown = (value: unknown) => (Array.isArray(value) ? value.join(',').replace(/,\s+/g, ',') : String(value));
  const isSame = (key: string) => asShown(before[key]) === asShown(after[key]);
  return Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => !NAMING_KEYS.has(key) && !isSame(key))
      .map((key) => [key, after[key] ?? null]),
  );
}

const NAMING_KEYS: ReadonlySet<string> = new Set(['kind', 'name', 'slug']);

/**
 * The keys a new project note starts with beside the ones Rust writes for every project: a
 * project note is title-only, so the form's name is its title and no `name:` is added.
 */
export function projectStartKeys(
  project: ProjectFrontmatterShape,
): Record<string, string | number | boolean | string[]> {
  const { kind: _kind, name: _name, ...keys } = projectToFrontmatter(project);
  return keys;
}
