import type { DomainCompositionRow } from "./domain-composition";
import { driftMarks } from "./drift-track";
import type { ProjectChanged } from "./project-changed";
import type { ProjectToCheck } from "./project-to-check";

/** The one fact a tile's second line says, most actionable first. */
export type TileFact =
  | { kind: "drift"; documentAgo: number | null; codeAgo: number | null; gone: boolean }
  | { kind: "no-definition" }
  | { kind: "path"; path: string }
  | { kind: "changed"; agoDays: number }
  | { kind: "elements"; count: number }
  | { kind: "no-path" };

const PATH_SEGMENTS_SHOWN = 2;

/** The last two segments of a code path, the part that names the file: `payment/gateway.ts`. */
export function shortPath(path: string): string {
  return path.split("/").filter(Boolean).slice(-PATH_SEGMENTS_SHOWN).join("/");
}

/**
 * Each drawn concept's fact. A capability says its drift, its last change or how many elements it
 * holds (a missing definition is said once, in the list beside the map, not on every tile); an
 * element its code path (what tells elements apart), a missing definition, its last change, or
 * that no path is written. O(concepts + rows).
 */
export function buildTileFacts({
  domains,
  toCheck,
  changed,
  nowMs,
  pathOfDocument,
}: {
  domains: readonly DomainCompositionRow[];
  toCheck: ProjectToCheck;
  changed: ProjectChanged;
  nowMs: number;
  pathOfDocument: (docSlug: string | null) => string | null;
}): Map<string, TileFact> {
  const stale = new Map(toCheck.rows.filter((row) => row.reason === "stale").map((row) => [row.nodeId, row] as const));
  const noDefinition = new Set(toCheck.rows.filter((row) => row.reason === "definition-missing").map((row) => row.nodeId));
  const changedAgo = new Map(changed.rows.map((row) => [row.id, row.agoDays] as const));
  const facts = new Map<string, TileFact>();
  const elementFact = (id: string, docSlug: string | null): TileFact => {
    const path = pathOfDocument(docSlug);
    if (path) return { kind: "path", path };
    if (noDefinition.has(id)) return { kind: "no-definition" };
    const ago = changedAgo.get(id);
    return ago !== undefined ? { kind: "changed", agoDays: ago } : { kind: "no-path" };
  };
  for (const domain of domains) {
    for (const capability of domain.capabilities) {
      const staleRow = stale.get(capability.id);
      const ago = changedAgo.get(capability.id);
      if (staleRow) {
        const marks = driftMarks(staleRow, nowMs);
        facts.set(capability.id, { kind: "drift", documentAgo: marks.documentAgo, codeAgo: marks.codeAgo, gone: marks.gone });
      } else if (ago !== undefined) facts.set(capability.id, { kind: "changed", agoDays: ago });
      else facts.set(capability.id, { kind: "elements", count: capability.elementCount });
      for (const element of capability.elements) facts.set(element.id, elementFact(element.id, element.docSlug));
    }
    for (const element of domain.looseElements) facts.set(element.id, elementFact(element.id, element.docSlug));
  }
  return facts;
}
