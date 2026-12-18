import type { LibrarySourceRow, VaultManifest } from "@/entities/docs-vault";
import { heldFolderOf } from "@/entities/vault-session";
import { librarySourceRow } from "@/features/library";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { LibraryPage, RoundCheck, RoundScope } from "@/shared/lib/open-vault/library-protocol";
import { askOpenVaultLibrary } from "@/shared/lib/open-vault/tauri-open-vault-library";
import { isOutdatedCode } from "@/shared/lib/open-vault/use-held-answer";

/** How long a round waits for the folder's next revision after the one it asked about moved on, and how often it looks. */
const REVISION_WAIT_MS = 5000;
const REVISION_LOOK_MS = 50;

export interface RoundLibrary {
  /** What the consistency check found; null for a round that judges nothing. */
  check: RoundCheck | null;
  /** The rows a draft is written from: the stale ones, and those asked for. */
  sources: LibrarySourceRow[];
  /** The pages a draft may revise, furniture left out. */
  pages: LibraryPage[];
}

/**
 * What a round asks of the open folder, answered in Rust with hashes measured for this pass alone.
 * A save under the question has it asked again of the folder as it then is.
 */
export async function askRoundLibrary(
  manifestNow: () => VaultManifest | null,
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
      return {
        check,
        sources: rows.flatMap((row) => {
          const file = files.get(row.path);
          return file ? [librarySourceRow(file, row)] : [];
        }),
        pages: pages.filter((page) => !page.isFurniture),
      };
    } catch (error) {
      if (!isOutdatedCode(failureCodeOf(error) ?? "") || performance.now() > giveUpAt) throw error;
    }
    while (heldFolderOf(manifestNow())?.identity === at && performance.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, REVISION_LOOK_MS));
    }
  }
}
