/**
 * The last thing computed for each folder, found again through the documents a later version of the
 * folder still holds: an unchanged file keeps its document object, so a save finds the folder's own
 * entry, and another folder, or a copy that shares no object, finds none.
 */
export interface FolderMemory<Value extends object> {
  last(documents: readonly object[]): Value | undefined;
  /** Keeps `value` in place of the folder's earlier one, which nothing holds afterwards. */
  keep(documents: readonly object[], value: Value): void;
}

/** A save that replaces, adds or removes a few files leaves one of these three where it was. */
function landmarks(documents: readonly object[]): object[] {
  if (documents.length === 0) return [];
  return [documents[0], documents[documents.length >> 1], documents[documents.length - 1]];
}

/** Both calls are O(1) in the folder's size. */
export function createFolderMemory<Value extends object>(): FolderMemory<Value> {
  // One box per folder: documents that left the folder point at the box, never at an old value.
  const boxes = new WeakMap<object, { value: Value }>();
  const boxOf = (documents: readonly object[]) => {
    for (const document of landmarks(documents)) {
      const box = boxes.get(document);
      if (box) return box;
    }
    return undefined;
  };
  return {
    last: (documents) => boxOf(documents)?.value,
    keep(documents, value) {
      const box = boxOf(documents) ?? { value };
      box.value = value;
      for (const document of landmarks(documents)) boxes.set(document, box);
    },
  };
}
