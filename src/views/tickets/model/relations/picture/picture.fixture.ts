import type { PictureFrame } from './layout';
import type { PicturePage } from './layouts-of-pages';
import type { PictureTicket } from './picture-ticket';

const HOUR_MS = 3_600_000;
export const TOP_MS = Date.UTC(2026, 11, 31, 18);

export const frame = (patch: Partial<PictureFrame> = {}): PictureFrame => ({ widthPx: 1452, heightPx: 820, hasStrip: false, stubPx: 42, measure: (text) => text.length * 7, dayOf: (atMs) => Math.floor(atMs / (24 * HOUR_MS)), ...patch });

/** A ticket that began and ended so many hours before the top; 0 is one that goes on. */
export const ticket = (number: number, beganHours: number, endedHours: number, patch: Partial<PictureTicket> = {}): PictureTicket => ({
  number: `T-${number}`, title: 'Say why a coupon does not apply to this order', beganMs: TOP_MS - beganHours * HOUR_MS, endedMs: TOP_MS - endedHours * HOUR_MS, isOpen: endedHours === 0, hasTabs: false, ...patch,
});

export const page = (tickets: PictureTicket[], rewrites: [later: number, earlier: number, lines?: number][] = []): PicturePage => ({
  topMs: TOP_MS, tickets, untaken: [], rewrites: rewrites.map(([later, earlier, lines = 20]) => ({ later: `T-${later}`, earlier: `T-${earlier}`, lines })),
});

/** `count` tickets of a busy repository, a third of them with lines into earlier ones; the same for the same seed. */
export function busyPage(count: number, seed: number, { perHour = 9, oldest = 1, newestHours = 0 } = {}): PicturePage {
  let state = seed;
  const random = () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
  const tickets = Array.from({ length: count }, (_, at) => {
    const ended = newestHours + (at / perHour) * (0.7 + random() * 0.6);
    return ticket(oldest + count - 1 - at, ended + 0.1 + random() ** 4 * 9, newestHours === 0 && at < 5 ? 0 : ended + 0.01, { hasTabs: random() < 0.2 });
  });
  const rewrites: [number, number, number][] = [];
  for (const later of tickets) {
    if (random() > 0.35) continue;
    const before = tickets.filter((other) => other.endedMs <= later.endedMs && other !== later && other.beganMs < later.beganMs);
    const earlier = before[Math.floor(random() ** 2 * Math.min(60, before.length))];
    if (earlier) rewrites.push([Number(later.number.slice(2)), Number(earlier.number.slice(2)), 10 + Math.floor(random() * 90)]);
  }
  return page(tickets, rewrites);
}
