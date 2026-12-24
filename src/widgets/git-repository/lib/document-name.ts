import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

import { nameOf } from "./file-names";

/** Git may spell a Korean name with its letters apart where the folder has them together. */
export const spelled = (path: string) => path.normalize("NFC");

/** `names`, by path below the open folder, by path from the top of the repository. */
export function fromTheTop(names: ReadonlyMap<string, string>, vaultPath: string, repoRoot: string | null): ReadonlyMap<string, string> {
  const [folder, top] = [vaultPath, repoRoot ?? vaultPath].map((path) => `${path.replaceAll("\\", "/").replace(/\/+$/, "")}/`) as [string, string];
  if (!folder.startsWith(top)) return new Map();
  const below = folder.slice(top.length);
  return new Map([...names].map(([path, name]) => [spelled(`${below}${path}`), name]));
}

/** What the reader calls a document of the open folder; `null` for another file, and where its file name already says it. */
export function documentNameOf(row: Pick<GitChangedRow, "path" | "document">, names: ReadonlyMap<string, string>): string | null {
  if (!row.document) return null;
  const name = names.get(spelled(row.path)) ?? row.document.title;
  return name && spelled(name) !== spelled(nameOf(row.path).replace(/\.md$/i, "")) ? name : null;
}
