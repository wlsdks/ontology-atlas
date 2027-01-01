import { layOutBelow, layOutPicture, type PictureFrame, type PictureLayout } from './layout';
import type { Beyond, Join, PictureTicket } from './picture-ticket';

/** The tickets of one answer; a later page is older. */
export interface PicturePage {
  topMs: number;
  tickets: readonly PictureTicket[];
  untaken: readonly string[];
  rewrites: readonly { later: string; earlier: string; lines: number }[];
}

/** What is joined on `pages`, each once, and what of it leads out of them. O(tickets + rewrites). */
function joinedOn(pages: readonly PicturePage[]): { joins: Join[]; beyond: Beyond[] } {
  const ticketOf = new Map(pages.flatMap(({ tickets }) => tickets.map((ticket) => [ticket.number, ticket] as const)));
  const rewrites = new Map(pages.flatMap(({ rewrites: told }) => told.map((rewrite) => [`${rewrite.later} ${rewrite.earlier}`, rewrite] as const)));
  const joins: Join[] = [];
  const beyond: Beyond[] = [];
  for (const { later, earlier, lines } of rewrites.values()) {
    const [one, other] = [ticketOf.get(later), ticketOf.get(earlier)];
    if (one && other) joins.push({ later: one, earlier: other, lines });
    else if (one) beyond.push({ ticket: one, side: 'out', number: earlier, lines });
    else if (other) beyond.push({ ticket: other, side: 'into', number: later, lines });
  }
  return { joins, beyond };
}

/** Lays out page under page, and keeps what it has laid out while the pages and the frame are the same. */
export function createPictureLayouts() {
  let kept: { frame: PictureFrame; laid: { page: PicturePage; layout: PictureLayout }[] } | null = null;
  return (pages: readonly PicturePage[], frame: PictureFrame): PictureLayout => {
    const before = kept && isSameFrame(kept.frame, frame) ? kept.laid : [];
    const isOther = (page: PicturePage, at: number) => before[at]?.page !== page;
    const laid = before.slice(0, pages.some(isOther) ? pages.findIndex(isOther) : pages.length);
    for (let at = laid.length; at < pages.length; at += 1) {
      const upTo = pages.slice(0, at + 1);
      const asked = { ...frame, tickets: upTo.flatMap(({ tickets }) => tickets), ...joinedOn(upTo), untaken: pages[0]!.untaken, topMs: pages[0]!.topMs };
      // Under tickets that all go on, the older ones are beside them and not below.
      const hasEnded = pages.slice(0, at).some(({ topMs, tickets }) => tickets.some(({ endedMs }) => endedMs < topMs));
      const above = hasEnded ? laid.at(-1)?.layout : undefined;
      laid.push({ page: pages[at]!, layout: above ? layOutBelow(asked, above) : layOutPicture(asked) });
    }
    kept = { frame, laid };
    return laid.at(-1)!.layout;
  };
}

/** The height counts only while a page is laid out anew. */
const isSameFrame = (one: PictureFrame, other: PictureFrame) => one.widthPx === other.widthPx && one.hasStrip === other.hasStrip && one.stubPx === other.stubPx && one.measure === other.measure && one.dayOf === other.dayOf;
