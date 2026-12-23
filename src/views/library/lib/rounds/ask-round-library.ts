import type { LibrarySourceRow, VaultManifest } from "@/entities/docs-vault";
import { heldFolderOf, type RevisionPast } from "@/entities/vault-session";
import { librarySourceRow } from "@/features/library";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { LibraryPage, RoundCheck, RoundScope } from "@/shared/lib/open-vault/library-protocol";
import { askOpenVaultLibrary } from "@/shared/lib/open-vault/tauri-open-vault-library";
import { isOutdatedCode } from "@/shared/lib/open-vault/use-held-answer";

/** How long a round waits for the folder's next revision after the one it asked about moved on. */
const REVISION_WAIT_MS = 5000;

export interface RoundLibrary {
  /** What the consistency check found; null for a round that judges nothing. */
  check: RoundCheck | null;
  /** The rows a draft is written from: the stale ones, with only the pages this round found, and those asked for. */
  sources: LibrarySourceRow[];
  /** The pages a draft may revise, furniture left out. */
  pages: LibraryPage[];
}

/**
 * What a round asks of the open folder, answered in Rust with hashes measured for this pass alone.
 * A save under the question has it asked again of the folder as it then is, once `revisionPast` says
 * the page holds it.
 */
export async function askRoundLibrary(
  manifestNow: () => VaultManifest | null,
  revisionPast: RevisionPast,
  language: string,
  { scope, hashes, sources = [] }: { scope: RoundScope | null; hashes: ReadonlyMap<string, string>; sources?: readonly string[] },
): Promise<RoundLibrary> {
  const giveUpAt = performance.now() + REVISION_WAIT_MS;
  for (;;) {
    const manifest = manifestNow();
    const at = heldFolderOf(manifest)?.identity;
    if (!at) throw new Error("no-manifest");
    const files = new Map((manifest?.sources ?? []).map((file) => [file.path, file] as const));
    const measured = [...hashes].flatMap(([path, sha256]) => {
      const file = files.get(path);
      return file ? [{ path, mtime: file.mtime, sha256 }] : [];
    });
    try {
      const { check, sources: rows, pages } = await askOpenVaultLibrary(at, language, { asks: "round", scope, measured, sources: [...sources] });
      const stale = check && new Set(check.stalePages);
      return {
        check,
        sources: rows.flatMap((row) => {
          const file = files.get(row.path);
          if (!file) return [];
          const source = librarySourceRow(file, row);
          return [stale ? { ...source, reviewPages: source.reviewPages?.filter((slug) => stale.has(slug)) } : source];
        }),
        pages: pages.filter((page) => !page.isFurniture),
      };
    } catch (error) {
      if (!isOutdatedCode(failureCodeOf(error) ?? "") || performance.now() > giveUpAt) throw error;
    }
    await revisionPast(at, giveUpAt - performance.now());
  }
}
