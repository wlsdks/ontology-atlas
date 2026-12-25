import type { MapEvidenceAvailability, ToReviewCounts } from "@/features/vault-ontology";
import type { ProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";

export type RecheckLineState =
  | Exclude<ToReviewCounts, { kind: "none" }>
  | { kind: "unmeasured" }
  | { kind: "hidden" };

/** Evidence a connected code folder would compare; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(["no-paths", "unreadable"]);

/**
 * Due items win the line; with none, evidence never compared asks for the code folder, unless one is
 * connected and choosing it again would change nothing: the concepts name no file, or the map is in
 * no repository. Then what could not be told keeps the way to
 * Review. Otherwise the map is calm.
 */
export function recheckLineState(
  counts: ToReviewCounts | null,
  availability: MapEvidenceAvailability,
  source: ProjectSourceReadiness["state"],
  /** A connected folder cannot be read now; `null` until that is known. */
  hasUnreadFolder: boolean | null,
): RecheckLineState {
  if (counts?.kind === "due") return counts;
  const isConnected = source === "bound" && (availability === "no-paths" || hasUnreadFolder !== true);
  if (UNMEASURED.has(availability) && source !== "loading" && !isConnected) return { kind: "unmeasured" };
  if (counts?.kind === "untold") return counts;
  return { kind: "hidden" };
}
