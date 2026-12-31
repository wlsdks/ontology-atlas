/** A file's size as Finder and GitHub show it, or nothing for a size nobody knows. */
export function formatAssetSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '';
  return `${(sizeBytes / 1_000_000).toFixed(1)} MB`;
}
