import type { MergedTicket, PartPlace } from '@/shared/contract/tickets';

/** Where one merged ticket was meant for and what else it changed, as its row tells it. */
export interface TicketWent {
  /** `no-scope` where there is none to compare with; `not-told` where the answer does not say why it names none. */
  scope: { kind: 'places'; places: readonly PartPlace[]; more: number } | { kind: 'no-scope' } | { kind: 'not-told' };
  /** `outside` alone gets an arrow. */
  went: { kind: 'outside' | 'changed'; places: readonly PartPlace[]; more: number } | { kind: 'inside' | 'gone' | 'not-told' };
}

const first = (places: readonly PartPlace[], most: number, of = places.length) => ({ places: places.slice(0, most), more: Math.max(0, of - Math.min(most, places.length)) });

/** At most `most` places a side; what more there is, is counted. */
export function ticketWent({ meantFor, wentTo, placesOutside, filesUntold }: MergedTicket, most: number): TicketWent {
  const outside = (wentTo ?? []).filter(({ isOutside }) => isOutside).map(({ place }) => place);
  const changed = (wentTo ?? []).map(({ place }) => place);
  // A scope of documents alone is told as none too, but what lies outside of it could be compared.
  const isWithoutScope = meantFor.length === 0 && placesOutside === 0 && changed.length > 0;
  return {
    scope: meantFor.length > 0 ? { kind: 'places', ...first(meantFor, most) } : { kind: isWithoutScope ? 'no-scope' : 'not-told' },
    went: wentTo === null ? { kind: 'gone' }
      : placesOutside > 0 ? { kind: 'outside', ...first(outside, most, placesOutside) }
      : isWithoutScope ? { kind: 'changed', ...first(changed, most) }
      : { kind: meantFor.length > 0 && filesUntold === 0 ? 'inside' : 'not-told' },
  };
}
