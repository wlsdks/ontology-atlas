import type { Join, PictureTicket } from './picture-ticket';

/** Which joins get a line in the picture is decided here and nowhere else. What gets none, the panel of its tickets tells. */
export function joinsWithLines(joins: readonly Join[], hasTitle: (ticket: PictureTicket) => boolean): Join[] {
  return joins.filter(({ later, earlier }) => hasTitle(later) && hasTitle(earlier));
}

/** And beside those: a ticket whose lines would all end at slim ones gets those into the nearest slim column, so that it does not stand out for nothing. */
export function joinsWithLinesToSlim(joins: readonly Join[], withLines: readonly Join[], hasTitle: (ticket: PictureTicket) => boolean, slimColumnOf: ReadonlyMap<PictureTicket, number>): Join[] {
  const drawn = new Set(withLines.flatMap(({ later, earlier }) => [later, earlier]));
  const isLonely = (ticket: PictureTicket) => hasTitle(ticket) && !drawn.has(ticket);
  return joins.filter(({ later, earlier }) => (isLonely(later) && slimColumnOf.get(earlier) === 0) || (isLonely(earlier) && slimColumnOf.get(later) === 0));
}
