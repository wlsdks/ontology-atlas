import { layOutBelow, layOutPicture, type PictureFrame, type PictureLayout } from './layout';
import type { Join, PictureTicket } from './picture-ticket';

/** The tickets of one answer; a later page is older. */
export interface PicturePage {
  topMs: number;
  tickets: readonly PictureTicket[];
  untaken: readonly string[];
  rewrites: readonly { later: string; earlier: string; lines: number }[];
}

/** The joins both ends of which are on `pages`, each once. O(tickets + rewrites). */
function joinsOn(pages: readonly PicturePage[], known: ReadonlyMap<string, Join>): Map<string, Join> {
  const ticketOf = new Map(pages.flatMap(({ tickets }) => tickets.map((ticket) => [ticket.number, ticket] as const)));
  const joins = new Map<string, Join>();
  for (const { rewrites } of pages) {
    for (const { later, earlier, lines } of rewrites) {
      const key = `${later} ${earlier}`;
      const [one, other] = [ticketOf.get(later), ticketOf.get(earlier)];
      if (one && other && !joins.has(key)) joins.set(key, known.get(key) ?? { later: one, earlier: other, lines });
    }
  }
  return joins;
}

/** Lays out page under page, and keeps what it has laid out while the pages and the frame are the same. */
export function createPictureLayouts() {
  let kept: { frame: PictureFrame; laid: { page: PicturePage; layout: PictureLayout; joins: Map<string, Join> }[] } | null = null;
  return (pages: readonly PicturePage[], frame: PictureFrame): PictureLayout => {
    const before = kept && isSameFrame(kept.frame, frame) ? kept.laid : [];
    const isOther = (page: PicturePage, at: number) => before[at]?.page !== page;
    const laid = before.slice(0, pages.some(isOther) ? pages.findIndex(isOther) : pages.length);
    for (let at = laid.length; at < pages.length; at += 1) {
      const upTo = pages.slice(0, at + 1);
      const joins = joinsOn(upTo, laid.at(-1)?.joins ?? new Map());
      const asked = { ...frame, tickets: upTo.flatMap(({ tickets }) => tickets), joins: [...joins.values()], untaken: pages[0]!.untaken, topMs: pages[0]!.topMs };
      // Under tickets that all go on, the older ones are beside them and not below.
      const hasEnded = pages.slice(0, at).some(({ topMs, tickets }) => tickets.some(({ endedMs }) => endedMs < topMs));
      const above = hasEnded ? laid.at(-1)?.layout : undefined;
      laid.push({ page: pages[at]!, joins, layout: above ? layOutBelow(asked, above) : layOutPicture(asked) });
    }
    kept = { frame, laid };
    return laid.at(-1)!.layout;
  };
}

/** The height counts only while a page is laid out anew. */
const isSameFrame = (one: PictureFrame, other: PictureFrame) => one.widthPx === other.widthPx && one.hasStrip === other.hasStrip && one.stubPx === other.stubPx && one.measure === other.measure && one.dayOf === other.dayOf;
