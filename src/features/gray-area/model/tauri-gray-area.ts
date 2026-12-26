import { isTauri } from '@tauri-apps/api/core';

import { call, type Failed, type Operations } from '@/shared/lib/atlas-client/call';
import type { ChangeRead, CheckEvidence, EvidenceBasis, GrayAreaDrift as AnsweredDrift, GrayAreaEdge as AnsweredEdge, GrayAreaNode as AnsweredNode, GrayAreaStop, GrayAreaWitness as AnsweredWitness, LeftOut, ScopeRead } from '../contract';

const WITHHELD: ChangeRead = { kind: 'withheld' };

export type GrayAreaNode = Omit<AnsweredNode, 'names' | 'path' | 'definition'> & Partial<Pick<AnsweredNode, 'names' | 'path' | 'definition'>>;
/** The changed lines a person may see. */
export type GrayAreaLines = Extract<ChangeRead, { kind: 'lines' }>;
/** Code whose last commit is later than its document's, by Git's dates alone. A request names its dates so. */
export interface GrayAreaDrift {
  slug: string;
  path: string;
  documentChangedAt: string;
  documentCommit?: string | null;
  sourceChangedAt: string;
  sourceCommit?: string | null;
  subject?: string | null;
  /** Read when its page opens. */
  change?: ChangeRead;
}
/** The lines of one code file, spelled as a request carries them and a saved record holds them. */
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
export type GrayAreaLeftOut = LeftOut;
export interface GrayAreaSnapshot extends Omit<CheckEvidence, 'basis' | 'nodes' | 'edges' | 'drift' | 'witnesses' | 'leftOut' | 'coverage'> {
  /** A record saved before the folders were kept has no `sourceRoots`. */
  basis: Omit<EvidenceBasis, 'sourceRoots'> & Partial<Pick<EvidenceBasis, 'sourceRoots'>>;
  nodes: GrayAreaNode[];
  edges: (Omit<AnsweredEdge, 'rationale'> & { rationale?: string })[];
  drift: GrayAreaDrift[];
  witnesses: GrayAreaWitness[];
  leftOut?: GrayAreaLeftOut[];
  coverage: Omit<CheckEvidence['coverage'], 'inventoryFiles' | 'sourceFolders'> & Partial<Pick<CheckEvidence['coverage'], 'inventoryFiles' | 'sourceFolders'>>;
}

/** Why a check gave no answer: its own word, or the code of an ask that failed. */
export interface CheckStop {
  why: GrayAreaStop | Failed<Operations['gray_area_evidence']['code']>['code'] | Failed['code'];
  leftOut: readonly GrayAreaLeftOut[];
}

/** What became of an ask of the check; `absent` outside the app. */
type Asked<Value> = { kind: 'read'; value: Value } | { kind: 'stopped'; stop: CheckStop } | { kind: 'absent' };
const ABSENT = { kind: 'absent' } as const;
const stopped = (why: CheckStop['why'], leftOut: CheckStop['leftOut'] = []) => ({ kind: 'stopped', stop: { why, leftOut } }) as const;

const driftOf = ({ documentDate, sourceDate, ...row }: AnsweredDrift): GrayAreaDrift => ({ ...row, documentChangedAt: documentDate, sourceChangedAt: sourceDate });
const edgeOf = ({ rationale, ...edge }: AnsweredEdge) => (rationale === null ? edge : { ...edge, rationale });
const witnessOf = (file: AnsweredWitness): GrayAreaWitness => {
  if (file.kind === 'refused') return { path: file.path, reason: file.reason, status: 'refused' };
  const { kind: status, isWholeFile: fileComplete, ...read } = file;
  return { ...read, fileComplete, status };
};

export async function readGrayAreaEvidence(vaultPath: string, projectSlug: string, selectedUids: readonly string[], expectedBindingDigest: string): Promise<Asked<GrayAreaSnapshot>> {
  if (!isTauri()) return ABSENT;
  const reply = await call('gray_area_evidence', { vaultPath, projectSlug, selectedUids, expectedBindingDigest });
  if (reply.kind === 'failed') return stopped(reply.failure.code);
  if (reply.value.kind === 'stopped') return stopped(reply.value.why, reply.value.leftOut);
  const { evidence } = reply.value;
  return { kind: 'read', value: { ...evidence, edges: evidence.edges.map(edgeOf), drift: evidence.drift.map(driftOf), witnesses: evidence.witnesses.map(witnessOf) } };
}

/** The lines that changed since the document of `drift` was written; withheld when nothing could tell. */
export async function readGrayAreaChange(vaultPath: string, projectSlug: string, { path, documentCommit, documentChangedAt }: GrayAreaDrift): Promise<ChangeRead> {
  if (!isTauri()) return WITHHELD;
  const reply = await call('gray_area_change', { vaultPath, projectSlug, path, documentCommit: documentCommit ?? null, documentDate: documentChangedAt });
  // An answer that never came told nothing of a secret, so the file is treated as one that may hold it.
  return reply.kind === 'ok' ? reply.value : WITHHELD;
}

/** Whether everything `snapshot` stands on is still as it was read. What cannot be told is not. */
export async function checkGrayAreaEvidence(vaultPath: string, { basis, witnesses }: GrayAreaSnapshot): Promise<boolean> {
  if (!isTauri()) return false;
  const seen = witnesses.flatMap(({ status, path, fullFileSha256 }) => (status === 'read' && fullFileSha256 ? [{ path, fullFileSha256 }] : []));
  const reply = await call('gray_area_standing', { vaultPath, basis: { ...basis, sourceRoots: basis.sourceRoots ?? [] }, seen });
  return reply.kind === 'ok' && reply.value;
}

/** The folder a check would read, or the one it may read once a person chose it. */
export type GrayAreaScope = Exclude<ScopeRead, { kind: 'stopped' }>;
export type GrayAreaScopePreview = Extract<ScopeRead, { kind: 'ready' }>;
export type GrayAreaSourceAccess = Extract<ScopeRead, { kind: 'needs-access' }>;

export async function readGrayAreaScope(vaultPath: string, projectSlug: string, picked: Operations['gray_area_scope']['input']['picked'] = null): Promise<Asked<GrayAreaScope>> {
  if (!isTauri()) return ABSENT;
  const reply = await call('gray_area_scope', { vaultPath, projectSlug, picked });
  if (reply.kind === 'failed') return stopped(reply.failure.code);
  return reply.value.kind === 'stopped' ? stopped(reply.value.why) : { kind: 'read', value: reply.value };
}
