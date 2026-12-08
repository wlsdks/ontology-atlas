import { WIKI_DIR } from "../library/wiki-page-schema";
import { ORGANIZATION_DIR } from "../vault-document/parse-frontmatter";
import type { OrganizationType } from "./native-vault/tauri-organization";

/**
 * What a folder holds, read from its files and nothing else: the rail, the landing and the settings
 * row all ask whether it is a map, a wiki or both, and a stored preference could disagree with files a
 * teammate pulled (`local-first.md`).
 * - map: any `kind:` node outside `wiki/`; `project.md` alone is enough, the vault README is not a node.
 * - wiki: anything under `wiki/`, `_template.md` included.
 * - organization: anything under `organization/`, `_template.md` included. With `map` it is a codebase
 *   folder still: code and an organization never share a rail.
 * None means an empty folder, or no folder: the shell shows the codebase rail then.
 */
export interface VaultShape {
  map: boolean;
  wiki: boolean;
  organization: boolean;
  /**
   * An organization document carrying one of the seven types: there is something to draw on its
   * Map. Always read from the files; a starter's chosen shape leaves it out.
   */
  organizationDocuments?: boolean;
}

export interface VaultShapeDoc {
  slug: string;
  frontmatter?: Record<string, unknown> | null;
}

export interface VaultContents {
  docCount: number;
  conceptCount: number;
  /** What a chooser calls the folder: `fde` for an organization folder, `code` for any other with documents, null when empty. */
  folderKind: FolderKind | null;
}

export type FolderKind = "code" | "fde";

/** The kinds the map draws; every "N concepts" count, here and in `canonical-census.ts`, uses it. */
export const MAP_CONCEPT_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

/**
 * Counts what a folder holds for a row offering to open it. `conceptCount` is the map's census, so a
 * row and the map agree; `docCount` is every document the walk parsed, wiki pages included, as
 * `manifest.docs.length` behind the header chip.
 */
export function countVaultContents(docs: ReadonlyArray<VaultShapeDoc>): VaultContents {
  let conceptCount = 0;
  for (const doc of docs) {
    if (doc.slug.startsWith(`${WIKI_DIR}/`)) continue;
    const kind = doc.frontmatter?.kind;
    if (typeof kind === "string" && MAP_CONCEPT_KINDS.has(kind)) conceptCount += 1;
  }
  const folderKind: FolderKind | null = docs.length === 0 ? null : isOrganizationFolder(docs) ? "fde" : "code";
  return { docCount: docs.length, conceptCount, folderKind };
}

/**
 * The types the organization commands read (`organization-documents/src/shape.rs`,
 * `DocumentType::parse`, an exact name); a document without one is listed as a problem, never drawn.
 */
const ORGANIZATION_DOCUMENT_TYPES: ReadonlySet<string> = new Set<OrganizationType>(["unit", "role", "system", "work", "decision", "commitment", "goal"]);

/** Whether the Map has this document to draw: not `_template.md` or `_log.md`, and one of the seven types. */
function isDrawnOrganizationDocument(doc: VaultShapeDoc): boolean {
  if (doc.slug.split("/").pop()!.startsWith("_")) return false;
  const type = doc.frontmatter?.type;
  return typeof type === "string" && ORGANIZATION_DOCUMENT_TYPES.has(type);
}

/** Whether a document lives in the organization folder, `_template.md` and `_log.md` included. */
export function isOrganizationDocumentSlug(slug: string): boolean {
  return slug.startsWith(`${ORGANIZATION_DIR}/`);
}

/**
 * Where an organization folder keeps what it writes for people. Nothing there is a concept: the MCP
 * refuses concept writes under it in every vault.
 */
const DELIVERABLES_DIR = "deliverables";

/**
 * A concept the map draws, or would: any `kind:` outside `wiki/`, `organization/` and
 * `deliverables/` but the README.
 */
function isMapDocument(doc: VaultShapeDoc): boolean {
  if (doc.slug.startsWith(`${WIKI_DIR}/`) || isOrganizationDocumentSlug(doc.slug) || doc.slug.startsWith(`${DELIVERABLES_DIR}/`)) return false;
  const kind = doc.frontmatter?.kind;
  return typeof kind === "string" && kind.trim() !== "" && kind !== "vault-readme";
}

/**
 * `organization` is exact only without a map: once `map` and `wiki` are both seen the walk stops,
 * since a folder with a map is a codebase folder whatever else it holds.
 */
export function describeVaultShape(docs: Iterable<VaultShapeDoc>): VaultShape {
  let map = false;
  let wiki = false;
  let organization = false;
  let organizationDocuments = false;
  for (const doc of docs) {
    if (doc.slug.startsWith(`${WIKI_DIR}/`)) wiki = true;
    else if (isOrganizationDocumentSlug(doc.slug)) {
      organization = true;
      if (!organizationDocuments && isDrawnOrganizationDocument(doc)) organizationDocuments = true;
    } else if (!map && isMapDocument(doc)) map = true;
    if (map && wiki) break;
  }
  return { map, wiki, organization, organizationDocuments };
}

/**
 * Whether the folder is an organization folder: documents under `organization/` (the starter's
 * template is enough) and no map. The walk stops at the first concept.
 */
export function isOrganizationFolder(docs: Iterable<VaultShapeDoc>): boolean {
  let organization = false;
  for (const doc of docs) {
    if (isMapDocument(doc)) return false;
    if (isOrganizationDocumentSlug(doc.slug)) organization = true;
  }
  return organization;
}
