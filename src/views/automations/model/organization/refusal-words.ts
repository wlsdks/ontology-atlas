import type { Refusal, Unreadable } from '@/shared/lib/automations/automation-listing';

import type { ChainWords } from './block-words';

/** The reasons a file cannot be read that have words of their own; every other one is a top block that is not plain YAML. */
const UNREADABLE_WITH_OWN_WORDS: ReadonlySet<Unreadable> = new Set(['notUtf8', 'noFrontmatter', 'neverCloses', 'tooLarge']);

/**
 * Why a file is not an automation, in the person's words, naming the block and the field the judge
 * named. A block or a line is counted from one, as a person counts it in the file.
 */
export function refusalSentence(t: ChainWords, refusal: Refusal): string {
  if (refusal.refusal === 'unreadable') return t(`refusal.unreadable.${UNREADABLE_WITH_OWN_WORDS.has(refusal.reason) ? refusal.reason : 'notYaml'}`);
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(refusal)) {
    if (key === 'refusal') continue;
    if (key === 'index' && typeof value === 'number') values.index = value + 1;
    else if (Array.isArray(value)) values[key] = value.join(', ');
    else if (value === null) values[key] = key === 'kind' ? 'none' : 'any';
    else values[key] = value as string | number;
  }
  return t(`refusal.${refusal.refusal}`, values);
}
