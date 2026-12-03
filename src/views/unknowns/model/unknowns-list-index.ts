import { unknownKey, type ConceptUnknowns } from './unknown-figures';

/** Where each shown row stands: its place in the whole list and the concept group that holds it. */
export interface UnknownsListIndex {
  /** Every shown row's key, in list order. */
  keys: readonly string[];
  position: ReadonlyMap<string, number>;
  group: ReadonlyMap<string, number>;
}

/** Built once per figure's groups, O(rows), so a key press or a render never scans the list. */
export function unknownsListIndex(groups: readonly ConceptUnknowns[]): UnknownsListIndex {
  const keys: string[] = [];
  const position = new Map<string, number>();
  const group = new Map<string, number>();
  groups.forEach((concept, groupIndex) => {
    for (const row of concept.rows) {
      const key = unknownKey(row);
      position.set(key, keys.length);
      group.set(key, groupIndex);
      keys.push(key);
    }
  });
  return { keys, position, group };
}

/** The key `step` rows from `current`, held at both ends; the first row when nothing is selected. */
export function adjacentKey(index: UnknownsListIndex, current: string | null, step: number): string | null {
  if (index.keys.length === 0) return null;
  const at = current === null ? -1 : index.position.get(current) ?? -1;
  return index.keys[Math.min(index.keys.length - 1, Math.max(0, at + step))]!;
}
