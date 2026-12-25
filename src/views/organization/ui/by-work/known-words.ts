import type { Band, KnownRow } from '../../model/work-bands';
import type { BandWords } from './use-band-words';

/** How a band says what stands: a decision of the work goes by its title, and says who made it. */
export function knownWords({ slug: own, isWork }: Band, { slug, says }: KnownRow, words: BandWords): { label: string; value: string; decider: string } {
  const isDecision = isWork && slug !== own && (says === 'outcome' || (says === 'threshold' && !words.standing(slug, 'outcome')));
  return {
    label: isDecision ? words.titleOf(slug) : words.subject(slug, says, own),
    value: words.standing(slug, says),
    decider: isDecision ? words.standing(slug, 'decided_by') : '',
  };
}
