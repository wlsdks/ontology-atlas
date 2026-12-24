/**
 * A folder as it gives way to the name before it: whole, then without its first parts, never without
 * `kept` of its last ones.
 */
export function folderForms(folder: string, kept: number): string[] {
  const parts = folder.split("/");
  const most = Math.max(1, Math.min(kept, parts.length));
  return [folder, ...Array.from({ length: parts.length - most }, (_, cut) => `…/${parts.slice(cut + 1).join("/")}`)];
}

/** How many last parts of `folder` tell it from every one of `others`; one when nothing has to be told apart. */
export function partsThatDiffer(folder: string, others: readonly string[]): number {
  const parts = folder.split("/").reverse();
  const shared = others.map((other) => {
    const theirs = other.split("/").reverse();
    const at = parts.findIndex((part, index) => part !== theirs[index]);
    return at === -1 ? parts.length : at + 1;
  });
  return Math.max(1, ...shared);
}
