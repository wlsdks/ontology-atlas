import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import { TASK_BASELINE_MAX_DOCUMENTS, type AskedDocument, type BaselineDocument, type CaptureFailure, type TaskBaselineReply } from './task-baseline-protocol';

export type TaskBaselineUnavailableReason =
  | CaptureFailure
  | 'capture_failed'
  | 'membership_changed'
  | 'context_changed';

export interface TaskBaselineSourceInspection {
  rootPath: string;
  sourceId: string;
  kind: 'git' | 'folder';
  revision: string;
  fingerprint: string;
  dirty: boolean | null;
  truncated: boolean;
  files: readonly string[];
}

interface TaskBaselineSourceBasis {
  kind: 'git' | 'folder';
  revision: string;
  fingerprint: string;
  dirty: boolean | null;
  rootPath: string;
  sourceId: string;
  files: readonly string[];
  scope: 'project-source-inspection';
  sourceBasisId: string;
}

type SourceUnavailableReason = 'missing' | 'read_failed' | 'truncated' | 'changed_during_capture';

interface TaskBaselineCommon {
  capturedAt: string;
  vaultId: string;
  scope: { requestedSlugs: readonly string[]; capturedSlugs: readonly string[] };
  counts: { requested: number; captured: number; bytes: number };
  sourceUnavailableReasons: readonly SourceUnavailableReason[];
}

export type TaskBaselineCaptureResult =
  | (TaskBaselineCommon & {
      status: 'available';
      documents: readonly BaselineDocument[];
      meaningBasis: string;
      sourceBasis: TaskBaselineSourceBasis | null;
    })
  | (TaskBaselineCommon & {
      status: 'unavailable';
      reasons: readonly TaskBaselineUnavailableReason[];
      documents: readonly [];
      meaningBasis: null;
      sourceBasis: null;
    });

export interface TaskBaselineCaptureRequest {
  vaultId: string;
  /** The granted vault folder the notes are read from. */
  rootPath: string;
  /** Each note in scope by slug, with its path below the vault; `null` when no file is listed. */
  documents: readonly AskedDocument[];
  isCurrent: () => boolean;
  inspectSource?: () => Promise<TaskBaselineSourceInspection | null>;
  now?: () => string;
}

const TASK_BASELINE_COMMAND = 'acp_task_baseline_capture';

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function deepFreeze<Value>(value: Value): Value {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function unavailableTaskBaseline(
  capturedAt: string,
  vaultId: string,
  requestedSlugs: readonly string[],
  reasons: readonly TaskBaselineUnavailableReason[],
  progress: { captured: number; bytes: number } = { captured: 0, bytes: 0 },
): TaskBaselineCaptureResult {
  return deepFreeze({
    status: 'unavailable' as const,
    capturedAt,
    vaultId,
    scope: { requestedSlugs: [...requestedSlugs], capturedSlugs: requestedSlugs.slice(0, progress.captured) },
    counts: { requested: requestedSlugs.length, captured: progress.captured, bytes: progress.bytes },
    sourceUnavailableReasons: [],
    reasons: [...new Set(reasons)],
    documents: [] as [],
    meaningBasis: null,
    sourceBasis: null,
  });
}

function canonicalSource(source: TaskBaselineSourceInspection) {
  return {
    kind: source.kind, rootPath: source.rootPath, sourceId: source.sourceId,
    revision: source.revision, fingerprint: source.fingerprint, dirty: source.dirty,
    truncated: source.truncated, files: source.files.toSorted(),
  };
}

/** The code source as both inspections saw it, or why there is none. */
async function sourceBasisOf(
  first: TaskBaselineSourceInspection | null,
  second: TaskBaselineSourceInspection | null,
): Promise<TaskBaselineSourceBasis | SourceUnavailableReason> {
  if (!first || !second) return 'missing';
  if (first.truncated || second.truncated) return 'truncated';
  const before = canonicalSource(first);
  const after = canonicalSource(second);
  if (JSON.stringify(before) !== JSON.stringify(after)) return 'changed_during_capture';
  if (!(after.rootPath.trim() && after.sourceId.trim() && after.revision.trim() && after.fingerprint.trim())) return 'missing';
  return {
    kind: after.kind,
    revision: after.revision,
    fingerprint: after.fingerprint,
    dirty: after.dirty,
    rootPath: after.rootPath,
    sourceId: after.sourceId,
    files: after.files,
    scope: 'project-source-inspection',
    sourceBasisId: `source:sha256:${await sha256(JSON.stringify(after))}`,
  };
}

/**
 * The turn's notes, read and hashed by the app (`acp_task_baseline_capture`), which reads each note
 * twice so equal times cannot hide bytes changed in between; the project's code source is
 * inspected before and after that call. Nothing here is sent to the agent or persisted.
 */
export async function captureTaskBaseline(request: TaskBaselineCaptureRequest): Promise<TaskBaselineCaptureResult> {
  const capturedAt = (request.now ?? (() => new Date().toISOString()))();
  const asked = request.documents.map((document) => document.slug);
  if (asked.length === 0) return unavailableTaskBaseline(capturedAt, request.vaultId, [], ['empty_scope']);
  // Counted before the source is inspected, so a refused scope runs no Git; the app counts again.
  if (asked.length > TASK_BASELINE_MAX_DOCUMENTS) return unavailableTaskBaseline(capturedAt, request.vaultId, asked, ['scope_too_large']);
  if (!request.isCurrent()) return unavailableTaskBaseline(capturedAt, request.vaultId, asked, ['context_changed']);
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('A task baseline is read by the installed app.');

  let firstSource: TaskBaselineSourceInspection | null = null;
  let sourceReadFailed = false;
  if (request.inspectSource) {
    try { firstSource = await request.inspectSource(); } catch { sourceReadFailed = true; }
    if (!request.isCurrent()) return unavailableTaskBaseline(capturedAt, request.vaultId, asked, ['context_changed']);
  }

  const reply = await invoke<TaskBaselineReply>(TASK_BASELINE_COMMAND, {
    rootPath: request.rootPath,
    documents: request.documents,
  });
  if (!request.isCurrent()) return unavailableTaskBaseline(capturedAt, request.vaultId, reply.slugs, ['context_changed']);
  if (reply.status === 'failed') return unavailableTaskBaseline(capturedAt, request.vaultId, reply.slugs, [reply.reason], reply);

  let sourceBasis: TaskBaselineSourceBasis | null = null;
  const sourceUnavailableReasons: SourceUnavailableReason[] = [];
  if (request.inspectSource) {
    let secondSource: TaskBaselineSourceInspection | null = null;
    try {
      secondSource = await request.inspectSource();
      if (!request.isCurrent()) return unavailableTaskBaseline(capturedAt, request.vaultId, reply.slugs, ['context_changed']);
    } catch { sourceReadFailed = true; }
    const basis = sourceReadFailed ? 'read_failed' : await sourceBasisOf(firstSource, secondSource);
    if (typeof basis === 'string') sourceUnavailableReasons.push(basis);
    else sourceBasis = basis;
  } else {
    sourceUnavailableReasons.push('missing');
  }

  if (!request.isCurrent()) return unavailableTaskBaseline(capturedAt, request.vaultId, reply.slugs, ['context_changed']);
  return deepFreeze({
    status: 'available' as const,
    capturedAt,
    vaultId: request.vaultId,
    scope: { requestedSlugs: reply.slugs, capturedSlugs: reply.slugs },
    counts: { requested: reply.slugs.length, captured: reply.documents.length, bytes: reply.bytes },
    sourceUnavailableReasons,
    documents: reply.documents,
    meaningBasis: reply.meaningBasis,
    sourceBasis,
  });
}
