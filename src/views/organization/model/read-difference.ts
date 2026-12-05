import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** What a read-the-sources turn changed, from the reads before and after it alone. */
export interface ReadDifference {
  claims: number;
  differ: number;
  known: number;
}

function claimCount(overview: OrganizationOverview): number {
  let count = 0;
  for (const document of overview.documents) {
    for (const relation of document.relations) for (const answer of relation.answers) count += answer.claims.length;
  }
  return count;
}

/** Each place accounts differ, by document and relation. */
function differKeys(overview: OrganizationOverview): Set<string> {
  return new Set(overview.accountsDiffer.map((row) => `${row.slug}\u0000${row.says}`));
}

/** Each thing not known yet, by its document: a relation nobody answered, or an open question's words. */
function unknownKeys(overview: OrganizationOverview): Map<string, string> {
  const keys = new Map(overview.notKnown.map((row) => [`missing\u0000${row.slug}\u0000${row.missing}`, row.slug]));
  for (const document of overview.documents) {
    for (const question of document.openQuestions) keys.set(`question\u0000${document.slug}\u0000${question.text}`, document.slug);
  }
  return keys;
}

/**
 * The parts the after-turn sentence says, in its order: each figure that is not zero. A turn that
 * changed none of them still says all three, so the person sees it ended and found nothing.
 */
export function afterTurnParts(difference: ReadDifference): (keyof ReadDifference)[] {
  const parts = (['claims', 'differ', 'known'] as const).filter((part) => difference[part] > 0);
  return parts.length > 0 ? parts : ['claims', 'differ', 'known'];
}

/**
 * The after-turn sentence's figures. An edit a person made while the turn ran counts with the
 * agent's: the sentence reports the folder. No figure goes below zero.
 */
export function readDifference(before: OrganizationOverview, after: OrganizationOverview): ReadDifference {
  const differBefore = differKeys(before);
  let differ = 0;
  for (const key of differKeys(after)) if (!differBefore.has(key)) differ += 1;
  const unknownAfter = unknownKeys(after);
  const documentsAfter = new Set(after.documents.map((document) => document.slug));
  let known = 0;
  // A document that left the overview (deleted, or now set aside) answered nothing.
  for (const [key, slug] of unknownKeys(before)) if (documentsAfter.has(slug) && !unknownAfter.has(key)) known += 1;
  return { claims: Math.max(0, claimCount(after) - claimCount(before)), differ, known };
}
