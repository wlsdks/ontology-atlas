import type { DiscoverySkipReason } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";
import type { SkippedUnlisted, SourceCopyPlan } from "./add-sources";
import type { NoteVaultFile, NoteVaultScan } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";
import type { TauriDropOffer } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";

/** What a drop or Copy all would copy, before the large-copy question. */
export interface CopyRequest {
  files: number;
  totalBytes: number;
  plan: SourceCopyPlan;
  /** Dropped folders refused whole because they are, or hold, the open folder. */
  holdsOpenFolder: string[];
}

/** Whether a drop brought anything to copy or to explain. */
export function requestHasNews(request: CopyRequest): boolean {
  return request.files > 0 || request.plan.skipped.length > 0 || request.holdsOpenFolder.length > 0;
}

/** Counts past the named skipped files, per reason. */
function unlistedBeyond(
  listed: readonly { reason: DiscoverySkipReason }[],
  counts: Partial<Record<DiscoverySkipReason, number>>,
): SkippedUnlisted {
  const unlisted: SkippedUnlisted = {};
  for (const [reason, count] of Object.entries(counts) as [DiscoverySkipReason, number][]) {
    const rest = count - listed.filter((row) => row.reason === reason).length;
    if (rest > 0) unlisted[reason] = rest;
  }
  return unlisted;
}

/** Rust already walked and offered the drop; the page holds only the strings to send back. */
export function requestFromNativeOffer(rootPath: string, offer: TauriDropOffer): CopyRequest {
  return {
    files: offer.files.length,
    totalBytes: offer.totalBytes,
    holdsOpenFolder: offer.holdsOpenFolder,
    plan: {
      rootPath,
      paths: offer.files.map((file) => file.path),
      skipped: offer.skipped.map((row) => ({ name: row.relativePath, reason: row.reason })),
      skippedUnlisted: unlistedBeyond(offer.skipped, offer.skippedCounts),
      ...(offer.truncated ? { truncatedAt: offer.files.length } : {}),
    },
  };
}

/**
 * The files a note-vault confirm chose, as the existing copy line runs them. What the walk did not
 * take counts across the whole vault, and the confirm already asked, so a large copy asks no more.
 */
export function requestFromNoteVault(
  rootPath: string,
  scan: Pick<NoteVaultScan, "skipped" | "skippedCounts" | "truncated">,
  files: readonly Pick<NoteVaultFile, "path" | "size">[],
): CopyRequest {
  return {
    files: files.length,
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    holdsOpenFolder: [],
    plan: {
      rootPath,
      paths: files.map((file) => file.path),
      skipped: scan.skipped.map((row) => ({ name: row.relativePath, reason: row.reason })),
      skippedUnlisted: unlistedBeyond(scan.skipped, scan.skippedCounts),
      ...(scan.truncated ? { truncatedAt: files.length } : {}),
      fromNoteVault: true,
    },
  };
}
