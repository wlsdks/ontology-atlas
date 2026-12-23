import type { OverviewAnswer, OverviewRelation } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The newest day one of the answer's claims was ruled out; empty when none was. */
export function ruledOutOn(answer: OverviewAnswer): string {
  let newest = '';
  for (const claim of answer.claims) if (claim.ruledOut && claim.ruledOut > newest) newest = claim.ruledOut;
  return newest;
}

/** The day the last answer of a relation nothing answers now was ruled out: somebody did say. `null` otherwise. */
export function leftRuledOut(relation: OverviewRelation | undefined): string | null {
  if (!relation || relation.answers.some((answer) => answer.standing)) return null;
  const days = relation.answers.filter((answer) => answer.retired === 'ruledOut').map(ruledOutOn);
  return days.sort().at(-1) || null;
}
