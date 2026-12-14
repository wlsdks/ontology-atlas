/**
 * The Overview's example: one commit of a small online store, as the app marked it. The capture run
 * writes it beside the pictures (`pnpm gateway:capture -- --only=store`), so the page types no count.
 */
export interface StoreExample {
  commit: string;
  files: readonly StoreFile[];
  /** The features the app marked, in the order the page names them. */
  concepts: readonly { slug: string; title: string }[];
}

export interface StoreFile {
  path: string;
  /** Lines added and removed together. */
  lines: number;
  /** The marked feature whose code this file is, or null when no document records it. */
  concept: string | null;
}

const PER_CONCEPT = 2;
const OUTSIDE = 1;

/**
 * The few paths the frame lists: two of each feature, then one that belongs to none, in the
 * commit's order. The rest are counted, so listed and counted always make the whole commit.
 */
export function listedFiles(example: StoreExample): { listed: readonly StoreFile[]; more: number } {
  const taken = new Map<string | null, number>();
  const listed = example.files.filter((file) => {
    const count = taken.get(file.concept) ?? 0;
    if (count >= (file.concept === null ? OUTSIDE : PER_CONCEPT)) return false;
    taken.set(file.concept, count + 1);
    return true;
  });
  return { listed, more: example.files.length - listed.length };
}
