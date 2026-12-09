import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyFocusAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { ToCheckRow } from "../../model/project-to-check";

/**
 * Where a row to check is resolved: every reason is settled in the concept's document (a stale
 * one by rewriting it to match the code); a concept with no document of its own opens on the map.
 */
export function toCheckRowAddress(row: ToCheckRow): AppAddress {
  return row.docSlug !== null ? docsVaultAddress({ slug: row.docSlug }) : topologyFocusAddress(row.nodeId);
}
