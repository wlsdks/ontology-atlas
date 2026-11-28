import { topologyFocusAddress, topologyProjectAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { VaultDoc } from "../../model/vault-manifest";
import { computeProjectSlug } from "../projects/project-slug";

const FOCUSABLE_ONTOLOGY_KINDS = new Set(["domain", "capability", "element"]);

/**
 * Project → `?p=<projectSlug>`; domain, capability or element → `?mode=focus&p=<slug>`; other kinds →
 * null.
 */
export function topologyAddressForDoc(doc: VaultDoc): AppAddress | null {
  const rawKind = doc.frontmatter?.kind;
  const kind = typeof rawKind === "string" ? rawKind.trim() : "";
  if (kind === "project") {
    const slug = computeProjectSlug(doc);
    return slug ? topologyProjectAddress(slug) : null;
  }
  if (FOCUSABLE_ONTOLOGY_KINDS.has(kind) && doc.slug) {
    return topologyFocusAddress(doc.slug);
  }
  return null;
}
