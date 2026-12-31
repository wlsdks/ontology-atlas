import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';

/** A concept by its slug and a folder by its path with a `/` at the end, so that the two never meet. */
export const keyOf = (place: PartPlace): string => (place.kind === 'concept' ? place.concept : `${place.folder}/`);

/** A line by its two places: its number moves with the others. */
export const lineKeyOf = ({ from, to }: Pick<ScopeLine, 'from' | 'to'>): string => `${keyOf(from)}>${keyOf(to)}`;
