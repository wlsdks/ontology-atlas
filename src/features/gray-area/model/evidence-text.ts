import type { GrayAreaSnapshot, GrayAreaWitness } from '@/shared/lib/project-source/tauri-gray-area';

const DATES = {
  compared: 'yes',
  codeWithoutHistory: 'no, the code folder is not a Git repository',
  documentsWithoutHistory: 'no, the ontology folder is not in a Git repository',
  unread: 'no, the Git history could not be read',
} as const satisfies Record<GrayAreaSnapshot['coverage']['dates'], string>;

/** Everything the panel shortens, whole: the exact time, every digest and every limit. */
export function evidenceText(snapshot: GrayAreaSnapshot, sourcePath: string, files: readonly GrayAreaWitness[]): string {
  const { basis, coverage } = snapshot;
  return [
    `Read at: ${snapshot.measuredAt}`,
    `Code folder: ${sourcePath}`,
    `Source folders: ${basis.sourceRoots?.join(', ') || 'not recorded'}`,
    `Files read: ${coverage.importsAvailable ? `${coverage.filesScanned} (limit ${coverage.maxFiles})` : 'the import scan did not run'}`,
    `Dates of documents and code compared: ${DATES[coverage.dates]}`,
    `Concepts without a date in Git: ${coverage.dates === 'compared' ? coverage.undated : 'not known'}`,
    `Imports it could not follow: ${coverage.unresolvedImports}`,
    `Languages not supported: ${coverage.unsupported.join(', ') || 'none met'}`,
    `Over a limit: ${coverage.importsLimited || coverage.readsLimited ? 'yes' : 'no'}`,
    ...coverage.limits.map((limit) => `Limit: ${limit}`),
    ...files.map((file) => `SHA-256 ${file.path}: ${file.fullFileSha256}`),
    `Code: ${basis.sourceFingerprint}`,
    `Relations: ${basis.graphDigest}`,
    `Documents: ${basis.bodyDigest}`,
    `Folder connection: ${basis.bindingDigest}`,
    `Check: ${snapshot.snapshotId}`,
  ].join('\n');
}
