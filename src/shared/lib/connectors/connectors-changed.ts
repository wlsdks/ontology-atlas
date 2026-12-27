/** Says that a folder's connectors file is not what a mounted list last read, so every other list reads it again. */
const readers = new Set<(by: object | null) => void>();

/** `by`: the store that made the change and knows it. */
export function tellConnectorsChanged(by: object | null = null): void {
  for (const reader of [...readers]) reader(by);
}

export function onConnectorsChanged(reader: (by: object | null) => void): () => void {
  readers.add(reader);
  return () => { readers.delete(reader); };
}
