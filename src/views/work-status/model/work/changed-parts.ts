import type { ChangedFile, Place, PlaceOf, TaskRead } from '@/shared/contract/work-changes';

export type ReadChanges = Extract<TaskRead, { kind: 'read' }>;

export interface LineSum {
  added: number;
  removed: number;
}

/** The files of one place, a part of the product or a folder, with the sum of their lines. */
export interface Part extends LineSum {
  key: string;
  of: PlaceOf;
  files: readonly ChangedFile[];
}

/** The places and files in the order they were first drawn in, and whether they were too many to draw all. */
export interface PartsOrder {
  parts: readonly string[];
  files: readonly string[];
  isLong: boolean;
}

const MOST_FILES = 16;
export const MOST_PARTS = 5;
export const MOST_FILES_OF_PART = 5;

export const linesOf = ({ lines }: ChangedFile): LineSum => (lines.kind === 'counted' ? lines : { added: 0, removed: 0 });
export const sumOf = (sums: readonly LineSum[]): LineSum => sums.reduce<LineSum>((all, { added, removed }) => ({ added: all.added + added, removed: all.removed + removed }), { added: 0, removed: 0 });
export const sizeOf = ({ added, removed }: LineSum): number => added + removed;

const keyOf = (of: PlaceOf) => (of.kind === 'folder' ? `folder:${of.folder}` : of.kind === 'concept' ? `concept:${of.concept}` : `module:${of.concept}:${of.folder}`);

function partsOf({ files, places }: ReadChanges): Part[] {
  const inPlace = places.map((): ChangedFile[] => []);
  for (const file of files) inPlace[file.place]?.push(file);
  return places.flatMap(({ of }: Place, index) => {
    const held = inPlace[index]!;
    return held.length > 0 ? [{ key: keyOf(of), of, files: held, ...sumOf(held.map(linesOf)) }] : [];
  });
}

const bySize = <T extends LineSum>(one: T, other: T) => sizeOf(other) - sizeOf(one);

/** `order` with what is new joined at the end, largest first; the same object where nothing is. */
function joined(order: PartsOrder | null, parts: readonly Part[]): PartsOrder {
  const [knownParts, knownFiles] = [new Set(order?.parts), new Set(order?.files)];
  const newParts = parts.filter(({ key }) => !knownParts.has(key)).sort(bySize);
  const files = parts.flatMap((part) => part.files);
  const newFiles = files.filter(({ path }) => !knownFiles.has(path)).sort((one, other) => bySize(linesOf(one), linesOf(other)));
  const isLong = order?.isLong || files.length > MOST_FILES || parts.length > MOST_PARTS;
  if (order && newParts.length === 0 && newFiles.length === 0 && isLong === order.isLong) return order;
  return { parts: [...(order?.parts ?? []), ...newParts.map(({ key }) => key)], files: [...(order?.files ?? []), ...newFiles.map(({ path }) => path)], isLong };
}

/** The parts of `read` in the order already on screen, so counts change where they stand; and that order with what joined it. */
export function arrange(read: ReadChanges, order: PartsOrder | null): { parts: Part[]; order: PartsOrder } {
  const found = partsOf(read);
  const next = joined(order, found);
  const at = (keys: readonly string[]) => new Map(keys.map((key, index) => [key, index]));
  const [partAt, fileAt] = [at(next.parts), at(next.files)];
  const parts = found
    .map((part) => ({ ...part, files: [...part.files].sort((one, other) => fileAt.get(one.path)! - fileAt.get(other.path)!) }))
    .sort((one, other) => partAt.get(one.key)! - partAt.get(other.key)!);
  return { parts, order: next };
}

/** The five parts in sight and those counted in one line; a part chosen from among the others takes the fifth place. */
export function splitParts(parts: readonly Part[], chosen: string | null): { shown: Part[]; rest: Part[] } {
  const shown = parts.slice(0, MOST_PARTS);
  const outside = parts.slice(MOST_PARTS).find(({ key }) => key === chosen);
  if (outside) shown[MOST_PARTS - 1] = outside;
  return { shown, rest: parts.filter((part) => !shown.includes(part)) };
}

export interface Overlap {
  /** The other task. */
  task: string;
  name: string;
  /** Files both changed; empty where they changed one part of the product in different files. */
  paths: string[];
  /** The part both changed. */
  of: PlaceOf;
}

/** Each other task on the list that changed the same files or the same part, once. */
export function overlapsOf({ places }: ReadChanges, nameOf: (task: string) => string | null): Overlap[] {
  const byTask = new Map<string, Overlap>();
  for (const { of, sharedWith } of places) {
    for (const { task, shares } of sharedWith) {
      const name = nameOf(task);
      if (name === null) continue;
      const held = byTask.get(task) ?? { task, name, paths: [], of };
      byTask.set(task, { ...held, paths: shares.kind === 'files' ? [...held.paths, ...shares.paths] : held.paths });
    }
  }
  return [...byTask.values()];
}
