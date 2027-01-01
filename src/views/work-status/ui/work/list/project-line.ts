import type { ProjectBox, ProjectPlace } from '@/shared/lib/features/list-seat';
import { groupedBy } from '@/shared/lib/grouped-by';

export const boxOf = (boxes: readonly ProjectBox[], path: string): ProjectBox | null => boxes.find(({ projects }) => projects.includes(path)) ?? null;

/** `path` among `paths`, where it stood or not, right after `after` or first. */
export function putAfter(paths: readonly string[], path: string, after: string | null): readonly string[] {
  const others = paths.filter((one) => one !== path);
  return others.toSpliced(after === null ? 0 : others.indexOf(after) + 1, 0, path);
}

/** The place of `path` in `line`, which holds projects and the heads of `boxes`: a project belongs to the box whose head stands over it. */
export function placeIn(line: readonly string[], path: string, boxes: readonly ProjectBox[]): ProjectPlace {
  const above = line.slice(0, line.indexOf(path));
  const isHead = (key: string) => boxes.some((box) => box.key === key);
  const last = above.at(-1);
  return { into: above.findLast(isHead) ?? null, after: last === undefined || isHead(last) ? null : last };
}

/**
 * `projects` as they stand: those of no box first, in `order`, then the boxes with their own. One the person never
 * moved stands after the others of no box. O(projects × boxes).
 */
export function arranged<Project extends { path: string }>(projects: readonly Project[], order: readonly string[], boxes: readonly ProjectBox[]): { loose: Project[]; boxes: { box: ProjectBox; projects: Project[] }[] } {
  const inOrder = (some: readonly Project[], paths: readonly string[]) => {
    const place = new Map(paths.map((path, index) => [path, index]));
    return some.toSorted((a, b) => (place.get(a.path) ?? paths.length) - (place.get(b.path) ?? paths.length));
  };
  const sorted = groupedBy(projects, ({ path }) => boxOf(boxes, path)?.key ?? null);
  return {
    loose: inOrder(sorted.get(null) ?? [], order),
    boxes: boxes.map((box) => ({ box, projects: inOrder(sorted.get(box.key) ?? [], box.projects) })),
  };
}
