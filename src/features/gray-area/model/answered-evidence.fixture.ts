import type { EvidenceRead } from '../contract';
import type { GrayAreaSnapshot } from './tauri-gray-area';

/** `snapshot` as the app answers it; what a check always says and the snapshot leaves out is filled in. */
export function answeredEvidence(snapshot: GrayAreaSnapshot): EvidenceRead {
  const { basis, nodes, edges, drift, witnesses, coverage, leftOut = [], ...rest } = snapshot;
  return {
    kind: 'read',
    evidence: {
      ...rest,
      leftOut,
      basis: { ...basis, sourceRoots: basis.sourceRoots ?? [] },
      nodes: nodes.map(({ names = {}, path = null, definition = null, ...node }) => ({ ...node, names, path, definition })),
      edges: edges.map(({ from, to, via, rationale = null }) => ({ from, to, via, rationale })),
      drift: drift.map(({ slug, path, documentChangedAt, documentCommit = null, sourceChangedAt, sourceCommit = null, subject = null }) =>
        ({ slug, path, documentDate: documentChangedAt, documentCommit, sourceDate: sourceChangedAt, sourceCommit, subject })),
      witnesses: witnesses.map((file) => file.status === 'read'
        ? {
          kind: 'read', path: file.path, text: file.text ?? '', actualRange: file.actualRange ?? { startLine: 1, endLine: 1 },
          fullFileSha256: file.fullFileSha256 ?? '', citation: file.citation ?? '', isWholeFile: file.fileComplete ?? true,
        }
        : { kind: 'refused', path: file.path, reason: file.reason ?? '' }),
      coverage: { ...coverage, inventoryFiles: coverage.inventoryFiles ?? coverage.filesScanned, sourceFolders: coverage.sourceFolders ?? basis.sourceRoots ?? [] },
    },
  };
}
