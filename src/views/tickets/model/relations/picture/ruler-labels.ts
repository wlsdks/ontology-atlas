import type { Clock } from './clock';
import { LABELS_APART_PX } from './measures';
import type { PictureTicket } from './picture-ticket';

const HOURS_OF_A_PART = 6;
const PARTS = ['night', 'morning', 'afternoon', 'evening'] as const;
/** A label stands this far under the rule or the moment it belongs to. */
const UNDER_PX = 4;
const LABEL_PX = 12;

export type DayPart = (typeof PARTS)[number];

export type RulerLabel = { y: number } & ({ kind: 'day'; atMs: number; rulePx: number | null } | { kind: 'part'; part: DayPart } | { kind: 'hour'; atMs: number });

export interface RulerAsked {
  tickets: readonly PictureTicket[];
  clock: Clock;
  topMs: number;
  nowPx: number;
  /** Hours, for a picture with many tickets a day. */
  byHour: boolean;
}

const startOfDay = (atMs: number) => new Date(atMs).setHours(0, 0, 0, 0);

/** One label for a day, and in it the parts of the day or the hours that something happened in; one too near to a day's goes. O(moments + hours). */
export function rulerLabels({ tickets, clock, topMs, nowPx, byHour }: RulerAsked): RulerLabel[] {
  const yOf = (atMs: number) => nowPx + clock.belowTop(atMs);
  const moments = [...new Set([topMs, ...tickets.flatMap(({ beganMs, endedMs }) => [beganMs, endedMs])])].sort((one, other) => other - one);
  if (tickets.length === 0) return [];
  const days: Extract<RulerLabel, { kind: 'day' }>[] = [];
  for (const atMs of moments) {
    const dayMs = startOfDay(atMs);
    if (dayMs === days.at(-1)?.atMs) continue;
    const endsMs = new Date(dayMs).setDate(new Date(dayMs).getDate() + 1);
    const rulePx = days.length === 0 ? null : yOf(endsMs);
    const y = (rulePx ?? nowPx) + UNDER_PX;
    if (days.length > 0 && y - days.at(-1)!.y < LABELS_APART_PX) continue;
    days.push({ kind: 'day', atMs: dayMs, rulePx, y });
  }
  const isFree = (y: number) => days.every((day) => Math.abs(day.y - y) >= LABELS_APART_PX);
  const within = byHour ? hourLabels(moments, yOf) : partLabels(moments, yOf, days);
  const labels: RulerLabel[] = [...days];
  let last = -Infinity;
  for (const label of within) {
    if (!isFree(label.y) || label.y - last < LABELS_APART_PX) continue;
    labels.push(label);
    last = label.y;
  }
  return labels.sort((one, other) => one.y - other.y);
}

function hourLabels(moments: readonly number[], yOf: (atMs: number) => number): RulerLabel[] {
  const hours = [...new Set(moments.map((atMs) => new Date(atMs).setMinutes(0, 0, 0)))];
  // The oldest moment lies after its hour began, which is then below the picture.
  return hours.filter((atMs) => atMs >= moments.at(-1)! && atMs < moments[0]!).map((atMs) => ({ kind: 'hour', atMs, y: yOf(atMs) - 2 * UNDER_PX }));
}

function partLabels(moments: readonly number[], yOf: (atMs: number) => number, days: readonly { y: number; atMs: number }[]): RulerLabel[] {
  const labels: RulerLabel[] = [];
  const startOfPart = (atMs: number) => {
    const hour = new Date(atMs).getHours();
    return new Date(atMs).setHours(hour - (hour % HOURS_OF_A_PART), 0, 0, 0);
  };
  let lastPart: number | null = null;
  for (const atMs of moments) {
    const partMs = startOfPart(atMs);
    if (partMs === lastPart) continue;
    lastPart = partMs;
    const day = days.find((each) => each.atMs === startOfDay(atMs) && Math.abs(each.y - yOf(atMs)) < LABELS_APART_PX);
    const y = day ? day.y + LABELS_APART_PX : yOf(atMs) + UNDER_PX;
    const endsPx = yOf(Math.max(partMs, moments.at(-1)!));
    if (y + LABEL_PX > endsPx + 6) continue;
    labels.push({ kind: 'part', part: PARTS[Math.floor(new Date(atMs).getHours() / HOURS_OF_A_PART)]!, y });
  }
  return labels;
}

