import {
  type FinishedMapCheck,
  type KeptMapCheckFinding,
  type MapCheckCounts,
  type MapCheckIdentity,
  type MapCheckReading,
  MAX_KEPT_FINDINGS,
} from '@/entities/library-round';
import type { MapCheckFinding, MapCheckResult } from '@/shared/lib/automations/tauri-map-check';

/** The result file stays under 2 MB; its counts take the rest. */
const MAX_KEPT_BYTES = 1_900_000;

/** No commit and no date, so a rebase or a later commit to the same file makes nothing new. */
const identityOf = (finding: MapCheckFinding): MapCheckIdentity => [finding.conceptId, finding.rule, finding.path];
const keyOf = (finding: MapCheckFinding) => JSON.stringify(identityOf(finding));

/** What the next check is measured from, with each finding known to be new since the check before marked. O(findings). */
export function finishMapCheck({ result, previous, id, endedAt }: {
  result: MapCheckResult;
  previous: MapCheckReading;
  id: string;
  endedAt: Date;
}): FinishedMapCheck {
  const kept = findingsThatFit(result.findings);
  const tooMany = kept.length < result.findings.length || result.totalFindings > kept.length;
  const before = previous.status === 'ok' ? previous.check : null;
  const canCompare = !tooMany && previous.status !== 'unreadable' && !before?.tooMany;
  const known = new Set(before?.findings.map(keyOf));
  const unseen = canCompare ? kept.filter((finding) => !known.has(keyOf(finding))) : [];
  const mayBeOld = mayBeLeftOutOf(before);
  const fresh = new Set(unseen.filter((finding) => !mayBeOld(finding)));
  return {
    v: 1,
    id,
    endedAt: endedAt.toISOString(),
    branch: result.branch,
    otherBranch: before && before.branch !== result.branch ? before.branch : null,
    concepts: result.concepts,
    compared: result.compared,
    notDated: result.notDated,
    partlyListed: result.partlyListed,
    hasCode: result.hasCode,
    totalFindings: Math.max(result.totalFindings, result.findings.length),
    tooMany,
    newKnown: canCompare && (unseen.length === 0 || fresh.size > 0),
    findings: kept.map((finding) => ({ ...finding, isNew: fresh.has(finding) })),
  };
}

/**
 * Whether a finding may be as old as the check before. A check names no concept it left out, but it
 * compared every one it found something in, and a change dated after it is new whatever it compared.
 */
function mayBeLeftOutOf(before: FinishedMapCheck | null): (finding: MapCheckFinding) => boolean {
  if (!before || (before.notDated === 0 && !before.partlyListed)) return () => false;
  const compared = new Set(before.findings.map((finding) => finding.conceptId));
  const endedAt = Date.parse(before.endedAt);
  return ({ conceptId, date }) => !compared.has(conceptId) && (date === null || Date.parse(date) <= endedAt);
}

function findingsThatFit(findings: readonly MapCheckFinding[]): MapCheckFinding[] {
  const encoder = new TextEncoder();
  const kept: MapCheckFinding[] = [];
  let bytes = 0;
  for (const { conceptId, rule, path, date, daysBehind } of findings) {
    const finding: MapCheckFinding = { conceptId, rule, path, date: date !== null && Number.isFinite(Date.parse(date)) ? date : null, daysBehind };
    bytes += encoder.encode(JSON.stringify({ ...finding, isNew: false })).length + 1;
    if (kept.length === MAX_KEPT_FINDINGS || bytes > MAX_KEPT_BYTES) break;
    kept.push(finding);
  }
  return kept;
}

const distinctConcepts = (findings: readonly KeptMapCheckFinding[]) => new Set(findings.map((finding) => finding.conceptId)).size;

export function mapCheckCounts(check: FinishedMapCheck): MapCheckCounts {
  const newFindings = check.findings.filter((finding) => finding.isNew);
  return {
    concepts: check.concepts,
    compared: check.compared,
    notDated: check.notDated,
    partlyListed: check.partlyListed,
    hasCode: check.hasCode,
    totalFindings: check.totalFindings,
    newFindings: newFindings.length,
    foundConcepts: check.tooMany ? null : distinctConcepts(check.findings),
    newConcepts: distinctConcepts(newFindings),
    tooMany: check.tooMany,
    newKnown: check.newKnown,
  };
}

export function newMapCheckIdentities(check: FinishedMapCheck): MapCheckIdentity[] {
  return check.findings.filter((finding) => finding.isNew).map(identityOf);
}
