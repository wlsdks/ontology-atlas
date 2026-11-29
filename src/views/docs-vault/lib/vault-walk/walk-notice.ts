import type { VaultManifest } from "@/entities/docs-vault";

type WalkNoticeKey = "sourceContract.filesTruncated" | "sourceContract.filesPruned" | "sourceContract.filesSkippedNotes";
type Translate = (key: WalkNoticeKey, values?: { count: number; names: string }) => string;

/**
 * What the walk left out, said beside the document count so the count never reads as complete:
 * a walk cut by its depth or entry limit, the folders it skipped, and the build output folders
 * among them that hold notes the page does not show. Empty when nothing was left out.
 */
export function walkNoticeLines(
  manifest: Pick<VaultManifest, "walkTruncated" | "prunedDirs" | "skippedNoteDirs">,
  t: Translate,
): string[] {
  const named = (dirs: readonly string[]) => ({ count: dirs.length, names: dirs.slice(0, 3).join(" · ") });
  return [
    manifest.walkTruncated ? t("sourceContract.filesTruncated") : "",
    manifest.skippedNoteDirs?.length ? t("sourceContract.filesSkippedNotes", named(manifest.skippedNoteDirs)) : "",
    manifest.prunedDirs?.length ? t("sourceContract.filesPruned", named(manifest.prunedDirs)) : "",
  ].filter(Boolean);
}
