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

/** When the tickets of three days really began and ended, in hours before the top, and whether each left something for a person. */
const THREE_DAYS: readonly [number: number, began: number, ended: number, hasTabs: 0 | 1][] = [[40, 1.62, 0, 0], [39, 1.63, 0, 0], [38, 1.69, 0, 0], [35, 2.27, 0, 0], [33, 2.32, 0, 0], [32, 2.34, 0, 0], [41, 1.6, 1.01, 0], [37, 2.06, 1.4, 0], [34, 2.29, 1.63, 0], [36, 2.11, 1.69, 0], [26, 10.48, 4.21, 1], [31, 6.26, 5.29, 1], [30, 9.02, 5.43, 1], [27, 10.47, 7.28, 1], [29, 10.02, 9.46, 0], [28, 10.24, 10.02, 0], [24, 10.5, 10.02, 0], [23, 10.86, 10.14, 0], [21, 11.13, 10.14, 0], [25, 10.49, 10.47, 0], [22, 11.07, 10.61, 0], [20, 12.04, 10.78, 1], [19, 16.41, 12.19, 0], [16, 31.25, 25.49, 0], [11, 34.92, 25.49, 0], [18, 29.76, 25.98, 0], [17, 31.09, 28.71, 1], [12, 33.09, 30.24, 0], [15, 32.18, 30.7, 1], [14, 32.89, 32.07, 0], [13, 33.07, 32.37, 0], [10, 34.92, 34.37, 0], [9, 40.26, 38.56, 1], [5, 43.38, 40.26, 0], [3, 43.41, 41.23, 0], [8, 41.89, 41.78, 0], [7, 42.19, 41.94, 0], [6, 43.11, 42.19, 0], [4, 43.39, 43.13, 0], [1, 75.45, 57.05, 1], [2, 73.67, 72.97, 1]];
const THREE_DAYS_REWRITES: [later: number, earlier: number, lines: number][] = [[12, 10, 24], [15, 14, 69], [16, 12, 55], [16, 15, 26], [17, 11, 90], [17, 14, 10], [17, 15, 101], [18, 12, 105], [18, 15, 57], [19, 16, 22], [31, 27, 84], [40, 18, 210], [40, 17, 160], [40, 16, 130], [40, 15, 892], [40, 14, 90], [37, 15, 98], [37, 16, 40], [37, 12, 60], [37, 10, 50], [41, 2, 14]];

export const threeDays = (): PicturePage => page(THREE_DAYS.map(([number, began, ended, hasTabs]) => ticket(number, began, ended, { hasTabs: hasTabs === 1 })), THREE_DAYS_REWRITES);
