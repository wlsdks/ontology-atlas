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

/** What the next check is measured from, with each finding the check before did not have marked new. O(findings). */
export function finishMapCheck({ result, previous, id, endedAt }: {
  result: MapCheckResult;
  previous: MapCheckReading;
  id: string;
  endedAt: Date;
}): FinishedMapCheck {
  const kept = findingsThatFit(result.findings);
  const tooMany = kept.length < result.findings.length || result.totalFindings > kept.length;
  const before = previous.status === 'ok' ? previous.check : null;
  const newKnown = !tooMany && previous.status !== 'unreadable' && !before?.tooMany;
  const known = new Set(newKnown ? before?.findings.map(keyOf) : []);
  return {
    v: 1,
    id,
    endedAt: endedAt.toISOString(),
    branch: result.branch,
    otherBranch: before && before.branch !== result.branch ? before.branch : null,
    concepts: result.concepts,
    compared: result.compared,
    notDated: result.notDated,
    hasCode: result.hasCode,
    totalFindings: Math.max(result.totalFindings, result.findings.length),
    tooMany,
    newKnown,
    findings: kept.map((finding) => ({ ...finding, isNew: newKnown && !known.has(keyOf(finding)) })),
  };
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
