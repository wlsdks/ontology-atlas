import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import {
  appendTauriMeaningTransitionBundle,
  canArchiveMeaningTransitions,
  observeMeaningTransitionRoot,
  readTauriMeaningTransitionArtifact,
  readTauriMeaningTransitionRecord,
  type MeaningTransitionRootIdentity,
} from '@/shared/lib/meaning-transition/tauri-meaning-transition-archive';
import type { MeaningTransitionV2 } from '@/shared/lib/meaning-transition/meaning-transition-protocol';
import {
  meaningTransitionTextDigest,
  parseMeaningTransition,
  verifyMeaningTransition,
} from '@/shared/lib/meaning-transition/tauri-meaning-transition';

export interface MeaningTransitionArtifactBytes { digest: `sha256:${string}`; content: string }

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const ARCHIVE_PREFIX = '.ontology-atlas/meaning-transitions/artifacts/';

export function meaningTransitionArtifactRef(digest: string): string {
  if (!DIGEST.test(digest)) throw new Error('Meaning transition artifact digest must be SHA-256.');
  return `${ARCHIVE_PREFIX}${digest.slice('sha256:'.length)}.artifact`;
}

function v2RecordFileName(record: Pick<MeaningTransitionV2, 'createdAt' | 'eventId'>): string {
  return `${record.createdAt.replaceAll(':', '-').replace('.', '-')}-${record.eventId}.md`;
}

function requiredV2Artifacts(record: MeaningTransitionV2): Map<string, string> {
  const result = new Map<string, string>();
  for (const artifact of Object.values(record.proposal.artifacts)) {
    if (artifact.ref !== meaningTransitionArtifactRef(artifact.contentDigest)) throw new Error('Meaning transition v2 artifact ref is not content-addressed.');
    result.set(artifact.contentDigest, artifact.ref);
  }
  if (result.size !== 3) throw new Error('Meaning transition v2 artifacts must have distinct content digests.');
  return result;
}

function assertCurrent(isCurrent: () => boolean): void {
  if (!isCurrent()) throw new Error('Meaning transition vault context changed.');
}

async function captureRoot(rootPath: string | null | undefined, isCurrent: () => boolean): Promise<{ rootPath: string; identity: MeaningTransitionRootIdentity }> {
  if (!rootPath || !canArchiveMeaningTransitions()) throw new Error('Meaning transition archival requires the installed Atlas app.');
  const identity = await observeMeaningTransitionRoot(rootPath);
  assertCurrent(isCurrent);
  return { rootPath, identity };
}

async function verifyV2Chain(
  rootPath: string,
  identity: MeaningTransitionRootIdentity,
  latest: MeaningTransitionV2,
  isCurrent: () => boolean,
): Promise<void> {
  let next = latest;
  const seen = new Set([latest.eventId]);
  for (let depth = 0; next.phase === 'terminal'; depth += 1) {
    if (depth >= 100 || !next.previous || seen.has(next.previous.eventId)) throw new Error('Meaning transition v2 chain is cyclic, missing, or over its bound.');
    const markdown = await readTauriMeaningTransitionRecord(rootPath, identity, v2RecordFileName(next.previous));
    assertCurrent(isCurrent);
    // Rust reads the record and checks that `next` names it unchanged, digest included.
    const previous = await parseMeaningTransition(markdown, next);
    assertCurrent(isCurrent);
    seen.add(previous.eventId);
    next = previous;
  }
  if (next.phase !== 'decision') throw new Error('Meaning transition v2 chain has no decision origin.');
}

/** Appends one explicit V2 decision or terminal snapshot; supplied facts remain unauthenticated. */
export async function appendMeaningTransitionV2(input: {
  capturedHandle: FileSystemDirectoryHandle;
  record: MeaningTransitionV2;
  artifacts: readonly MeaningTransitionArtifactBytes[];
  writable: boolean;
  isCurrent: () => boolean;
}): Promise<{ status: 'archived'; fileName: string; created: boolean }> {
  const rootPathAtEntry = getTauriVaultRootPath(input.capturedHandle);
  const record = structuredClone(input.record);
  const artifactsAtEntry = input.artifacts.map(({ digest, content }) => ({ digest, content }));
  const isCurrent = input.isCurrent;
  if (!input.writable) throw new Error('A writable ontology folder is required.');
  assertCurrent(isCurrent);
  // Held as a value until it is used, so a check that fails first does not leave it unheard.
  const capturedRoot = captureRoot(rootPathAtEntry, isCurrent).then(
    (root) => ({ root }),
    (error: unknown) => ({ error }),
  );
  const verified = await verifyMeaningTransition(record);
  if (verified.status !== 'verified') throw new Error('Meaning transition v2 digest verification failed.');
  assertCurrent(isCurrent);
  const { markdown, decisionArtifact } = verified;
  const required = requiredV2Artifacts(record);
  const supplied = new Map<string, MeaningTransitionArtifactBytes>(artifactsAtEntry.map((artifact) => [artifact.digest, artifact]));
  if (supplied.size !== artifactsAtEntry.length || supplied.size !== required.size
    || [...required.keys()].some((digest) => !supplied.has(digest))) throw new Error('Meaning transition v2 artifacts do not exactly match the record.');
  for (const artifact of supplied.values()) {
    if (!DIGEST.test(artifact.digest) || await meaningTransitionTextDigest(artifact.content) !== artifact.digest) throw new Error('Meaning transition v2 artifact digest verification failed.');
    assertCurrent(isCurrent);
  }
  if (record.proposal.rows.length !== 1) throw new Error('Meaning transition v2 live archive currently requires one exact writer row.');
  const row = record.proposal.rows[0];
  const before = supplied.get(record.proposal.artifacts.retainedBefore.contentDigest);
  const preview = supplied.get(record.proposal.artifacts.preview.contentDigest);
  const decision = supplied.get(record.proposal.artifacts.decision.contentDigest);
  if (!before || !preview || !decision || await meaningTransitionTextDigest(before.content) !== row.rawGuardDigest
    || await meaningTransitionTextDigest(preview.content) !== row.expectedPersistedDigest
    || decision.content !== decisionArtifact) {
    throw new Error('Meaning transition v2 artifact roles do not match the sealed before, preview, and decision bytes.');
  }
  assertCurrent(isCurrent);
  const captured = await capturedRoot;
  if ('error' in captured) throw captured.error;
  const { rootPath, identity } = captured.root;
  assertCurrent(isCurrent);
  if (record.phase === 'terminal') {
    await verifyV2Chain(rootPath, identity, record, isCurrent);
    assertCurrent(isCurrent);
  }
  const fileName = v2RecordFileName(record);
  const result = await appendTauriMeaningTransitionBundle({ rootPath, expectedRootIdentity: identity, recordFileName: fileName, recordContent: markdown, artifacts: [...supplied.values()] });
  assertCurrent(isCurrent);
  if (result.recordFileName !== fileName || result.artifacts.length !== supplied.size) throw new Error('Native meaning transition v2 publication receipt mismatched.');
  for (const artifact of supplied.values()) {
    if (await readTauriMeaningTransitionArtifact(rootPath, identity, artifact.digest) !== artifact.content) throw new Error('Archived meaning transition v2 artifact readback mismatched.');
    assertCurrent(isCurrent);
  }
  const reopened = await readTauriMeaningTransitionRecord(rootPath, identity, fileName);
  assertCurrent(isCurrent);
  // Reading it back verifies every digest again.
  await parseMeaningTransition(reopened);
  assertCurrent(isCurrent);
  if (reopened !== markdown) throw new Error('Archived meaning transition v2 record readback mismatched.');
  assertCurrent(isCurrent);
  return { status: 'archived', fileName: result.recordFileName, created: result.recordCreated };
}
