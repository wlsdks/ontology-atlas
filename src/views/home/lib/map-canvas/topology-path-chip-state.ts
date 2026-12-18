/**
 * What the path chip may claim. If either endpoint does not resolve in this vault, say only that: a
 * hop count, "no path" or the copy button all presuppose both nodes exist, and a copied packet
 * would hand an agent two absent slugs as fact.
 */
export type TopologyPathChipState =
  | { kind: "awaiting-target"; sourceTitle: string }
  | { kind: "missing-endpoints"; missing: readonly string[] }
  /** Both ends resolve and no answer joins or parts them yet, or Rust could not answer. */
  | { kind: "unanswered"; sourceTitle: string; targetTitle: string }
  | { kind: "no-path"; sourceTitle: string; targetTitle: string }
  | { kind: "resolved"; sourceTitle: string; targetTitle: string; hops: number };

export interface TopologyPathChipInput {
  sourceSlug: string | null;
  targetSlug: string | null;
  /** Null on failure; never substitute the slug. */
  sourceTitle: string | null;
  targetTitle: string | null;
  /** The way's length, null when nothing joins the two, undefined until Rust has answered. */
  hopCount: number | null | undefined;
}

export function resolveTopologyPathChipState({
  sourceSlug,
  targetSlug,
  sourceTitle,
  targetTitle,
  hopCount,
}: TopologyPathChipInput): TopologyPathChipState | null {
  if (!sourceSlug) return null;

  const missing: string[] = [];
  if (!sourceTitle) missing.push(sourceSlug);
  if (targetSlug && !targetTitle) missing.push(targetSlug);
  if (missing.length > 0) return { kind: "missing-endpoints", missing };

  const resolvedSourceTitle = sourceTitle as string;
  if (!targetSlug || !targetTitle) {
    return { kind: "awaiting-target", sourceTitle: resolvedSourceTitle };
  }
  if (hopCount === undefined) {
    return { kind: "unanswered", sourceTitle: resolvedSourceTitle, targetTitle };
  }
  if (hopCount === null) {
    return { kind: "no-path", sourceTitle: resolvedSourceTitle, targetTitle };
  }
  return {
    kind: "resolved",
    sourceTitle: resolvedSourceTitle,
    targetTitle,
    hops: hopCount,
  };
}

export function canCopyTopologyPathPacket(
  state: TopologyPathChipState | null,
): boolean {
  return state?.kind === "resolved" || state?.kind === "no-path";
}
