import { invoke, isTauri } from '@tauri-apps/api/core';

export interface GrayAreaNode {
  uid: string;
  slug: string;
  title: string;
  /** Every `display` name the document has, under the key it is written as. */
  names?: Readonly<Record<string, string>>;
  kind: string;
  path?: string | null;
  /** The first paragraph, which defines the concept; absent when a table or a list stands there. */
  definition?: string | null;
  body: string;
  bodyDigest: string;
}
/** `rationale` is the reason the document gives for the relation. */
interface GrayAreaEdge { from: string; to: string; via: string; rationale?: string }
/** Changed lines of one place, under the unindented line that opens what they stand in. */
export interface GrayAreaChangedPart { within?: string; lines: { added: boolean; text: string }[] }
/** Code whose last commit is later than its document's, by Git's dates alone. */
export interface GrayAreaDrift {
  slug: string;
  path: string;
  documentChangedAt: string;
  documentCommit?: string | null;
  sourceChangedAt: string;
  sourceCommit?: string | null;
  subject?: string | null;
  /** Read when its page opens; null when the change has no lines to show. */
  change?: GrayAreaChange | GrayAreaWithheld | null;
}
export interface GrayAreaChange { parts: GrayAreaChangedPart[]; cut: boolean }
/** The lines may hold a secret, or that could not be told: nothing of the file is shown or sent. */
export interface GrayAreaWithheld { withheld: true }
export interface GrayAreaWitness {
  path: string;
  status: 'read' | 'refused' | 'omitted';
  text?: string;
  actualRange?: { startLine: number; endLine: number };
  fullFileSha256?: string;
  citation?: string;
  reason?: string;
  fileComplete?: boolean;
}
interface GrayAreaBasis {
  projectSlug: string;
  selectedUids: string[];
  sourceId: string;
  sourceFingerprint: string;
  sourceRoots?: string[];
  graphDigest: string;
  bodyDigest: string;
  bindingDigest: string;
}
/** A document the check could not tell apart by its `uid`, and the fault the ontology's reader names. */
export interface GrayAreaLeftOut {
  slug: string;
  reason: 'missing-uid' | 'invalid-uid' | 'duplicate-uid' | 'invalid-merged-uids' | 'invalid-merged-uid' | 'duplicate-merged-uid' | 'primary-merged-uid-collision';
}
export interface GrayAreaSnapshot {
  contract: 'grayAreaEvidence:v1';
  snapshotId: string;
  measuredAt: string;
  basis: GrayAreaBasis;
  nodes: GrayAreaNode[];
  edges: GrayAreaEdge[];
  imports: { from: string; to: string; kind: string; sourceRole: string; importUsage: string }[];
  drift: GrayAreaDrift[];
  recordedReads: { slug: string; kind: string; statement: string; paths: string[]; ranges: { path: string; from: number; to: number }[] }[];
  witnesses: GrayAreaWitness[];
  /** Absent on a check made before documents could be left out. */
  leftOut?: GrayAreaLeftOut[];
  coverage: {
    filesScanned: number;
    maxFiles: number;
    importsAvailable: boolean;
    importsLimited: boolean;
    unresolvedImports: number;
    unsupported: string[];
    readsLimited: boolean;
    recordedReadsTotal: number;
    /** Whether the dates of the documents and the code could be compared; only then is no change an answer. */
    dates: 'compared' | 'codeWithoutHistory' | 'documentsWithoutHistory' | 'unread';
    /** Concepts naming code for which Git has no date, of the document or of the code. */
    undated: number;
    limits: string[];
  };
}

export async function readGrayAreaEvidence(vaultPath: string, projectSlug: string, selectedUids: string[], expectedBindingDigest: string): Promise<GrayAreaSnapshot | null> {
  if (!isTauri()) return null;
  return invoke<GrayAreaSnapshot>('read_gray_area_evidence', { vaultPath, projectSlug, selectedUids, expectedBindingDigest });
}

/** The lines that changed since the document of `drift` was written. */
export async function readGrayAreaChange(vaultPath: string, projectSlug: string, drift: GrayAreaDrift): Promise<GrayAreaDrift['change']> {
  if (!isTauri()) return null;
  return invoke<GrayAreaChange | GrayAreaWithheld | null>('read_gray_area_change', { vaultPath, projectSlug, drift });
}

export async function checkGrayAreaEvidence(vaultPath: string, snapshot: GrayAreaSnapshot): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('check_gray_area_evidence', { vaultPath, basis: snapshot.basis, witnesses: snapshot.witnesses });
}

export interface GrayAreaScopePreview { projectSlug: string; sourcePath: string; sourceId: string; bindingDigest: string; maxFiles: number }
export interface GrayAreaSourceAccessRequired { code: 'source-root-not-granted'; sourcePath: string; bindingDigest: string; /** `NEWER_GRANTS` when a newer Atlas wrote the grants. */ detail?: string | null }
export function grayAreaSourceAccessRequired(error: unknown): GrayAreaSourceAccessRequired | null {
  if (!error || typeof error !== 'object') return null;
  const value = error as Partial<GrayAreaSourceAccessRequired>;
  return value.code === 'source-root-not-granted' && typeof value.sourcePath === 'string' && value.sourcePath.startsWith('/')
    && typeof value.bindingDigest === 'string' && /^sha256:[a-f0-9]{64}$/.test(value.bindingDigest)
    ? value as GrayAreaSourceAccessRequired : null;
}
export async function previewGrayAreaScope(vaultPath:string,projectSlug:string,recovery?:{selectedSourcePath:string;expectedBindingDigest:string}):Promise<GrayAreaScopePreview|null>{
  if(!isTauri())return null;
  return invoke<GrayAreaScopePreview>('preview_gray_area_scope',{vaultPath,projectSlug,...recovery});
}
