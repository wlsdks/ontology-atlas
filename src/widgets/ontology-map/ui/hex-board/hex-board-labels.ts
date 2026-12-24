import type { TileTrust } from "../../model/board/trust-board";

export interface HexBoardLabels {
  staleOnly: string;
  regionsOnly: string;
  /** Said once when the board had to widen (a region overflowed). */
  widened: string;
  tooltip: (facts: { name: string; stale: boolean; needs: number; users: number; elements: number; dependents: number | null }) => string;
  domainMeta: (facts: { capabilities: number; elements: number }) => string;
  /** A domain's capabilities to review, or with none how many were not compared; null while no code is. */
  domainStale: (counts: { stale: number; unchecked: number } | null) => string | null;
  /** What a project holds, beside its name; null while it is not counted. */
  projectMeta: (projectId: string) => string | null;
  relief: string;
  /** A capability tile's state for a screen reader, with its "check first" number when it has one. */
  tileTrust: (trust: TileTrust, checkFirst: number | null) => string;
  dependents: (count: number) => string;
  regionDependents: (count: number) => string;
}
