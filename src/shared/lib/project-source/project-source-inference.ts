/**
 * Project source inference, the pure half the browser workbench runs. Callers
 * collect candidates (the app's `inspect_project_source`); this ranks them. An enclosing git repository wins
 * (a boundary the person drew, and the probe normalizes to it anyway); else the
 * nearest manifest-bearing ancestor, never the outermost, since a too-wide root
 * passes silently. Node `path:` values only score the nominee, so one bad path
 * cannot move the root. Never self-confirming: a person or `confirm` writes it.
 */

import { compareText } from '../locale-text/compare-text';
import type { ProjectSourceReceipt } from './project-source-receipt';

const PROJECT_SOURCE_INFERENCE_CONTRACT = 'projectSourceInference:v1';

type ProjectSourceCandidateMarker =
  | 'enclosing_git_repository'
  | 'ancestor_project_manifest';

type ProjectSourceConfidence = 'high' | 'medium' | 'low';

type WitnessSummary = ProjectSourceReceipt['witnessSummary'];

export interface ProjectSourceCandidate {
  rootPath: string;
  kind: 'git' | 'folder';
  marker: ProjectSourceCandidateMarker;
  ancestorDepth: number;
  evidence: string[];
}

export interface ProjectSourceProposal {
  contract: typeof PROJECT_SOURCE_INFERENCE_CONTRACT;
  status: 'proposed' | 'none';
  candidate: ProjectSourceCandidate | null;
  alternatives: ProjectSourceCandidate[];
  confidence: ProjectSourceConfidence;
  reason: ProjectSourceCandidateMarker | 'no_enclosing_source';
  supportRatio: number | null;
  witnessSummary: WitnessSummary | null;
  vaultIsSourceRoot: boolean;
}

const MARKER_RANK: Readonly<Record<ProjectSourceCandidateMarker, number>> = {
  enclosing_git_repository: 0,
  ancestor_project_manifest: 1,
};

function isMarker(value: unknown): value is ProjectSourceCandidateMarker {
  return value === 'enclosing_git_repository' || value === 'ancestor_project_manifest';
}

type CandidateInput = Omit<ProjectSourceCandidate, 'evidence'> & { evidence?: unknown };

function isCandidate(value: unknown): value is CandidateInput {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.rootPath === 'string'
    && entry.rootPath.length > 0
    && (entry.kind === 'git' || entry.kind === 'folder')
    && isMarker(entry.marker)
    && Number.isInteger(entry.ancestorDepth)
    && (entry.ancestorDepth as number) >= 0
  );
}

function normalizeCandidate(value: CandidateInput): ProjectSourceCandidate {
  return {
    rootPath: value.rootPath,
    kind: value.kind,
    marker: value.marker,
    ancestorDepth: value.ancestorDepth,
    evidence: Array.isArray(value.evidence)
      ? value.evidence.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
      : [],
  };
}

/** Marker rank, then nearest to the vault, then path. */
function rankProjectSourceCandidates(candidates: unknown): ProjectSourceCandidate[] {
  return (Array.isArray(candidates) ? candidates : [])
    .filter(isCandidate)
    .map(normalizeCandidate)
    .sort((left, right) => (
      MARKER_RANK[left.marker] - MARKER_RANK[right.marker]
      || left.ancestorDepth - right.ancestorDepth
      || compareText(left.rootPath, right.rootPath)
    ));
}

function supportRatio(witnessSummary: WitnessSummary | null | undefined): number | null {
  if (
    !witnessSummary
    || !Number.isInteger(witnessSummary.total)
    || !Number.isInteger(witnessSummary.supported)
    || witnessSummary.total <= 0
  ) return null;
  return witnessSummary.supported / witnessSummary.total;
}

/**
 * Confidence describes the evidence: a git root whose declared paths land
 * is `high`, an uncheckable git root `medium`, a manifest nominee `low` until
 * its paths land.
 */
function rateProjectSourceCandidate(
  candidate: ProjectSourceCandidate | null,
  witnessSummary: WitnessSummary | null,
): ProjectSourceConfidence {
  if (!candidate) return 'low';
  const ratio = supportRatio(witnessSummary);
  if (candidate.marker === 'enclosing_git_repository') {
    if (ratio === null) return 'medium';
    if (ratio >= 0.8) return 'high';
    if (ratio >= 0.5) return 'medium';
    return 'low';
  }
  if (ratio !== null && ratio >= 0.8) return 'medium';
  return 'low';
}

export function inferProjectSourceProposal(input: {
  vaultRootPath?: string;
  candidates?: unknown;
  witnessSummary?: WitnessSummary | null;
} = {}): ProjectSourceProposal {
  const ranked = rankProjectSourceCandidates(input.candidates);
  const candidate = ranked[0] ?? null;
  const witnessSummary = input.witnessSummary || null;
  if (!candidate) {
    return {
      contract: PROJECT_SOURCE_INFERENCE_CONTRACT,
      status: 'none',
      candidate: null,
      alternatives: [],
      confidence: 'low',
      reason: 'no_enclosing_source',
      supportRatio: null,
      witnessSummary,
      vaultIsSourceRoot: false,
    };
  }
  return {
    contract: PROJECT_SOURCE_INFERENCE_CONTRACT,
    status: 'proposed',
    candidate,
    alternatives: ranked.slice(1),
    confidence: rateProjectSourceCandidate(candidate, witnessSummary),
    reason: candidate.marker,
    supportRatio: supportRatio(witnessSummary),
    witnessSummary,
    vaultIsSourceRoot: typeof input.vaultRootPath === 'string'
      && input.vaultRootPath.length > 0
      && candidate.rootPath === input.vaultRootPath,
  };
}
