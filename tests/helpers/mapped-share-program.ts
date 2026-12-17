import type { MappedShare, MapAnalysisShare, WidestShare } from '@/shared/lib/vault-folder/native-vault/map-analysis-protocol';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

/** `widest_mapped_share`, answered by the Rust the app runs. */
export async function askWidestMappedShare(lines: readonly (MapAnalysisShare | null)[]): Promise<WidestShare | null> {
  const answer = await askServeProgram({ command: 'widest_mapped_share', lines });
  if ('error' in answer) throw new Error(answer.error);
  return answer.ok as WidestShare | null;
}

/** Every share of `total` abilities by how many are off the map, asked ahead so a test reads it at once. */
async function sharesOf(total: number): Promise<MappedShare[]> {
  const asked = Array.from({ length: total + 1 }, (_, offMap) => askWidestMappedShare([{ total, offMap }]));
  return (await Promise.all(asked)).map((widest) => widest!.share);
}

/** A project line's figures, with the share Rust states for it; the first of `totals` is the one meant without a total. */
export async function mappingFiguresOf(...totals: [number, ...number[]]) {
  const shares = new Map(await Promise.all(totals.map(async (total) => [total, await sharesOf(total)] as const)));
  return (abilitiesUncovered: number, abilitiesTotal = totals[0]) => {
    const share = shares.get(abilitiesTotal)?.[abilitiesUncovered];
    if (!share) throw new Error(`No share of ${abilitiesTotal} abilities was asked for.`);
    return { abilitiesUncovered, abilitiesTotal, share };
  };
}
