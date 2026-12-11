export type ComparisonAvailability = 'comparable' | 'missing-before' | 'stale-before' | 'unknown';
type MeaningDeltaKind = 'added' | 'removed' | 'changed' | 'unchanged' | 'uncomparable';
type MeaningFacet = 'definition' | 'condition' | 'exception' | 'unit' | 'actor' | 'scope' | 'relation' | 'evidence' | 'unknown' | 'path' | 'cosmetic';

interface MeaningValuePresence {
  present: boolean;
  value?: unknown;
}

export interface TaskReviewIdentity {
  vaultId: string;
  sessionGeneration: number;
  userEventId: string;
  requestId: string | number;
  toolCallId: string;
}

export interface TaskReviewRequest {
  outcome: string;
  nonGoals: string[] | null;
}

export interface TrustedBeforeSnapshot {
  trust: 'vault_read' | 'model_claim';
  vaultId: string;
  target: string;
  mtime: number;
  contentDigest: string;
  sourceRevision: string | null;
  meaningRevision: string | null;
  completeRead: boolean;
  fields: Record<string, MeaningValuePresence>;
}

export interface MeaningClaimInput {
  claimId: string;
  facet: MeaningFacet;
  field: string;
  after: MeaningValuePresence;
  sourceRefs?: string[];
  counterevidence?: string[];
  unknowns?: string[];
}

export interface MeaningDiffItem {
  id: string;
  claimId: string;
  facet: MeaningFacet;
  kind: MeaningDeltaKind;
  before: MeaningValuePresence;
  after: MeaningValuePresence;
  sourceRefs: string[];
  counterevidence: string[];
  unknowns: string[];
  meaningImpact: 'review-required' | 'not-assessed';
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

function equal(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function delta(before: MeaningValuePresence, after: MeaningValuePresence): MeaningDeltaKind {
  if (!before.present && after.present) return 'added';
  if (before.present && !after.present) return 'removed';
  if (!before.present && !after.present) return 'unchanged';
  return equal(before.value, after.value) ? 'unchanged' : 'changed';
}

function stringMap(value: MeaningValuePresence): Map<string, string> | null {
  if (!value.present || !value.value || typeof value.value !== 'object' || Array.isArray(value.value)) return null;
  const entries = Object.entries(value.value as Record<string, unknown>);
  if (!entries.every(([, item]) => typeof item === 'string')) return null;
  return new Map(entries as Array<[string, string]>);
}

export interface ComparisonBasis {
  mtime: number;
  contentDigest: string;
  sourceRevision: string;
  meaningRevision: string;
}

function knownBasis(basis: ComparisonBasis): boolean {
  return Number.isFinite(basis.mtime)
    && /^sha256:[a-f0-9]{64}$/.test(basis.contentDigest)
    && basis.sourceRevision.trim().length > 0
    && basis.meaningRevision.trim().length > 0;
}

function availabilityFor(input: {
  identity: TaskReviewIdentity;
  target: string;
  expectedBefore: ComparisonBasis;
  snapshot: TrustedBeforeSnapshot | null;
}): ComparisonAvailability {
  const before = input.snapshot;
  if (!before) return 'missing-before';
  if (before.trust !== 'vault_read' || before.vaultId !== input.identity.vaultId || before.target !== input.target) return 'unknown';
  if (!before.completeRead || !knownBasis(input.expectedBefore)) return 'unknown';
  if (!Number.isFinite(before.mtime)
    || !/^sha256:[a-f0-9]{64}$/.test(before.contentDigest)
    || typeof before.sourceRevision !== 'string' || !before.sourceRevision.trim()
    || typeof before.meaningRevision !== 'string' || !before.meaningRevision.trim()) return 'unknown';
  if (before.mtime !== input.expectedBefore.mtime
    || before.contentDigest !== input.expectedBefore.contentDigest
    || before.sourceRevision !== input.expectedBefore.sourceRevision
    || before.meaningRevision !== input.expectedBefore.meaningRevision) return 'stale-before';
  return 'comparable';
}

export function buildMeaningDiff(input: {
  identity: TaskReviewIdentity;
  target: string;
  expectedBefore: ComparisonBasis;
  snapshot: TrustedBeforeSnapshot | null;
  claims: MeaningClaimInput[];
}): { availability: ComparisonAvailability; items: MeaningDiffItem[]; coverage: { total: number; inspected: number; omitted: number; complete: boolean } } {
  const availability = availabilityFor(input);
  const comparable = availability === 'comparable';
  const items: MeaningDiffItem[] = [];
  for (const claim of input.claims) {
    const before = comparable
      ? input.snapshot!.fields[claim.field] ?? { present: false }
      : { present: false };
    const previousMap = stringMap(before);
    const nextMap = stringMap(claim.after);
    const targets: Array<string | null> = previousMap !== null && nextMap !== null
      ? [...new Set([...(previousMap?.keys() ?? []), ...(nextMap?.keys() ?? [])])].sort()
      : [null];
    if (targets.length === 0) targets.push(null);
    for (const target of targets) {
      const previous = target === null ? before : previousMap?.has(target)
        ? { present: true, value: previousMap.get(target) }
        : { present: false };
      const next = target === null ? claim.after : nextMap?.has(target)
        ? { present: true, value: nextMap.get(target) }
        : { present: false };
      items.push({
        id: `${input.identity.userEventId}:${input.identity.requestId}:${claim.claimId}${target === null ? '' : `:${target}`}`,
        claimId: claim.claimId,
        facet: claim.facet,
        kind: comparable ? delta(previous, next) : 'uncomparable',
        before: previous,
        after: next,
        sourceRefs: [...(claim.sourceRefs ?? [])],
        counterevidence: [...(claim.counterevidence ?? [])],
        unknowns: [...(claim.unknowns ?? [])],
        meaningImpact: claim.facet === 'path' || claim.facet === 'cosmetic' ? 'not-assessed' : 'review-required',
      });
    }
  }
  const inspected = comparable ? items.length : 0;
  return {
    availability,
    items,
    coverage: { total: items.length, inspected, omitted: items.length - inspected, complete: inspected === items.length },
  };
}

export async function buildProposalBinding(input: {
  identity: TaskReviewIdentity;
  request: TaskReviewRequest;
  sourceRevision: string | null;
  meaningRevision: string | null;
  contentDigest: string | null;
  rawInput: Record<string, unknown>;
}): Promise<typeof input & { digest: string }> {
  const frozen = structuredClone(input);
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(frozen)));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const deepFreeze = <Value>(value: Value): Value => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
      Object.freeze(value);
    }
    return value;
  };
  return deepFreeze({ ...frozen, digest: `sha256:${hex}` });
}

