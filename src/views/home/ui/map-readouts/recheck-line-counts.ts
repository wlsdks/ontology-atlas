import type { MapEvidenceAvailability, ToReviewCounts } from "@/features/vault-ontology";
import type { ProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";

export type RecheckLineState =
  | { kind: "due"; counts: ToReviewCounts }
  | { kind: "unmeasured" }
  | { kind: "hidden" };

/** Evidence a connected code folder would compare; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(["no-paths", "unreadable"]);

/**
 * Due items win the line; with none, evidence never compared asks for the code folder, unless one is
 * connected and it is the concepts that name no file. Otherwise the map is calm.
 */
export function recheckLineState(
  counts: ToReviewCounts | null,
  availability: MapEvidenceAvailability,
  source: ProjectSourceReadiness["state"],
): RecheckLineState {
  if (counts && counts.total > 0) return { kind: "due", counts };
  const isConnected = source === "bound" && availability === "no-paths";
  if (UNMEASURED.has(availability) && source !== "loading" && !isConnected) return { kind: "unmeasured" };
  return { kind: "hidden" };
}
