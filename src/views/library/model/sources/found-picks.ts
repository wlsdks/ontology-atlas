import type { SourceCandidate } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";

/** A found document's own path, which names it wherever it was found. */
export const candidatePath = ({ rootPath, relativePath }: SourceCandidate) => `${rootPath}/${relativePath}`;

/**
 * The paths whose tick a person turned from where it stood: a document of the open folder starts
 * ticked, one of a connected code folder does not. Kept this way, a document found later starts right.
 */
export type TurnedTicks = ReadonlySet<string>;

export const NOTHING_TURNED: TurnedTicks = new Set();

export function isTicked(candidate: SourceCandidate, isInFolder: boolean, turned: TurnedTicks): boolean {
  return turned.has(candidatePath(candidate)) !== isInFolder;
}

export function withTurned(turned: TurnedTicks, candidate: SourceCandidate): TurnedTicks {
  const next = new Set(turned);
  const key = candidatePath(candidate);
  if (!next.delete(key)) next.add(key);
  return next;
}

/** All documents of the open folder in or out at once; those of a code folder stay as they are. */
export function withAllInFolder(turned: TurnedTicks, inFolder: readonly SourceCandidate[], ticked: boolean): TurnedTicks {
  const next = new Set(turned);
  for (const candidate of inFolder) {
    if (ticked) next.delete(candidatePath(candidate));
    else next.add(candidatePath(candidate));
  }
  return next;
}
