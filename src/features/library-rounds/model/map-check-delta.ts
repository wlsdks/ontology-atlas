import {
  type FinishedMapCheck,
  type KeptMapCheckFinding,
  type MapCheckCounts,
  type MapCheckIdentity,
  type MapCheckReading,
  MAX_KEPT_FINDINGS,
} from '@/entities/library-round';
import type { MapCheckFinding, MapCheckResult } from '@/shared/lib/automations/tauri-map-check';

/** The result file stays under 2 MB: the findings first, then the concepts left out; its counts take the rest. */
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
  const { kept, bytes } = fitting(result.findings.slice(0, MAX_KEPT_FINDINGS).map(asKept), MAX_KEPT_BYTES);
  const tooMany = kept.length < result.findings.length || result.totalFindings > kept.length;
  const before = previous.status === 'ok' ? previous.check : null;
  const comparedWith = tooMany || before?.tooMany ? null : before;
  const known = new Set(comparedWith?.findings.map(keyOf));
  const unseen = comparedWith ? kept.filter((finding) => !known.has(keyOf(finding))) : [];
  const ageOf = agesAfter(comparedWith);
  const fresh = new Set(unseen.filter((finding) => ageOf(finding) === 'new'));
  return {
    id,
    endedAt: endedAt.toISOString(),
    branch: result.branch,
    otherBranch: before && before.branch !== result.branch ? before.branch : null,
    concepts: result.concepts,
    compared: result.compared,
    notDated: result.notDated,
    leftOut: fitting(result.leftOut, MAX_KEPT_BYTES - bytes).kept,
    partlyListed: result.partlyListed,
    hasCode: result.hasCode,
    totalFindings: Math.max(result.totalFindings, result.findings.length),
    tooMany,
    isFirst: previous.status === 'none',
    newKnown: comparedWith !== null && (fresh.size > 0 || unseen.every((finding) => ageOf(finding) !== 'unknown')),
    findings: kept.map((finding) => ({ ...finding, isNew: fresh.has(finding) })),
  };
}

/**
 * How old a finding the check before did not list is. A change dated after that check is new whatever
 * it compared, and so is anything in a concept it compared. One in a concept it left out may only now
 * have come to light. Of a concept it does not mention nothing is known when it names only some of
 * what it left out; one it found something in was compared.
 */
function agesAfter(before: FinishedMapCheck | null): (finding: MapCheckFinding) => 'new' | 'leftOut' | 'unknown' {
  if (!before) return () => 'unknown';
  const endedAt = Date.parse(before.endedAt);
  const leftOut = new Set(before.leftOut);
  const namesAllLeftOut = !before.partlyListed && leftOut.size === before.notDated;
  const compared = new Set(before.findings.map((finding) => finding.conceptId));
  return ({ conceptId, date }) => {
    if (date !== null && Date.parse(date) > endedAt) return 'new';
    if (leftOut.has(conceptId)) return 'leftOut';
    return namesAllLeftOut || compared.has(conceptId) ? 'new' : 'unknown';
  };
}

const asKept = ({ conceptId, rule, path, date, daysBehind }: MapCheckFinding): KeptMapCheckFinding => ({
  conceptId, rule, path, date: date !== null && Number.isFinite(Date.parse(date)) ? date : null, daysBehind, isNew: false,
});

/** The first of `items` that take at most `budget` bytes of the file. */
function fitting<Item>(items: readonly Item[], budget: number): { kept: Item[]; bytes: number } {
  const encoder = new TextEncoder();
  const kept: Item[] = [];
  let bytes = 0;
  for (const item of items) {
    const size = encoder.encode(JSON.stringify(item)).length + 1;
    if (bytes + size > budget) break;
    bytes += size;
    kept.push(item);
  }
  return { kept, bytes };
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
    changedConcepts: check.tooMany ? null : distinctConcepts(check.findings.filter((finding) => finding.rule === 'codeChanged')),
    newConcepts: distinctConcepts(newFindings),
    tooMany: check.tooMany,
    isFirst: check.isFirst,
    newKnown: check.newKnown,
  };
}

export function newMapCheckIdentities(check: FinishedMapCheck): MapCheckIdentity[] {
  return check.findings.filter((finding) => finding.isNew).map(identityOf);
}
