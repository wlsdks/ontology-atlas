import { KIND_FOLDERS } from "@/shared/lib/open-vault/validation-protocol";

/**
 * Where a document belongs for its kind, the address `slug-outside-kind-folder` asks for.
 * The folders are the validator's own (`KIND_FOLDERS`, generated from its schema): projects and
 * documents live at the root and never move. The file keeps its name.
 */
const KIND_FOLDER_NAMES: ReadonlySet<string> = new Set(Object.values(KIND_FOLDERS));

const folderOf = (kind: string): string | null => (Object.hasOwn(KIND_FOLDERS, kind) ? KIND_FOLDERS[kind]! : null);

function splitSlug(slug: string): { dir: string[]; tail: string } {
  const segments = slug.split("/").filter(Boolean);
  return { dir: segments.slice(0, -1), tail: segments[segments.length - 1] ?? "" };
}

export function kindFolderAddress(slug: string, kind: string): string | null {
  const folderName = folderOf(kind);
  if (!folderName) return null;
  const { dir, tail } = splitSlug(slug);
  if (!tail) return null;
  const parent = dir[dir.length - 1];
  if (parent === folderName) return null;
  if (parent !== undefined && KIND_FOLDER_NAMES.has(parent)) {
    return [...dir.slice(0, -1), folderName, tail].join("/");
  }
  return `${folderName}/${tail}`;
}

export function reclassifyMoveTarget(
  slug: string,
  fromKind: string | null | undefined,
  toKind: string | null | undefined,
): string | null {
  if (!toKind || !fromKind || toKind === fromKind) return null;
  const fromFolder = folderOf(fromKind);
  const { dir } = splitSlug(slug);
  if (!fromFolder || dir[dir.length - 1] !== fromFolder) return null;
  return kindFolderAddress(slug, toKind);
}
