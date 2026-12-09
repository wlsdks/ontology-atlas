import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyFocusAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { ToCheckReason, ToCheckRow } from "../../model/project-to-check";

/** Reasons a person resolves in the document; a stale capability is judged beside its code on the map. */
const DOCUMENT_REASONS: ReadonlySet<ToCheckReason> = new Set(["raised", "changed-since-review", "unverifiable", "definition-missing"]);

/** Where a row to check is resolved. */
export function toCheckRowAddress(row: ToCheckRow): AppAddress {
  return DOCUMENT_REASONS.has(row.reason) && row.docSlug !== null ? docsVaultAddress({ slug: row.docSlug }) : topologyFocusAddress(row.nodeId);
}
