import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { gigabytes, type ResourceSize } from './resource-form';

export interface BarPart {
  /** `null`: every program outside sessions. */
  session: MonitorSession | null;
  from: number;
  amount: number;
}

export interface ResourceBarRead {
  total: number;
  /** By session number, then what no session holds; together the computer's own figure. */
  parts: readonly BarPart[];
  used: number;
}

function barOf(sessions: readonly MonitorSession[], used: number, total: number, held: (session: MonitorSession) => number): ResourceBarRead {
  const parts: BarPart[] = [];
  let from = 0;
  const add = (session: MonitorSession | null, amount: number) => {
    if (amount <= 0) return;
    parts.push({ session, from, amount });
    from += amount;
  };
  // A session's own figure is counted another way than the computer's, so together they may pass it.
  for (const session of sessions) add(session, Math.min(held(session), used - from));
  add(null, used - from);
  return { total, parts, used };
}

/** `null` until macOS gives a cores figure, which its first sample does not carry. */
export function coresBarOf(sample: LoadRead, sessions: readonly MonitorSession[]): ResourceBarRead | null {
  if (!sample.mac || sample.mac.cpuCores === null) return null;
  return barOf(sessions, sample.mac.cpuCores, sample.mac.coreCount, ({ agent }) => (agent.pid === null ? 0 : (sample.sessions[agent.pid]?.cpuCores ?? 0)));
}

export function memoryBarOf(sample: LoadRead, sessions: readonly MonitorSession[]): ResourceBarRead | null {
  if (!sample.mac) return null;
  return barOf(sessions, gigabytes(sample.mac.memoryUsedBytes), gigabytes(sample.mac.memoryTotalBytes), ({ agent }) =>
    agent.pid === null ? 0 : gigabytes(sample.sessions[agent.pid]?.memoryBytes ?? 0));
}

/** `under`: the slice is too thin for its number, which then stands below the bar. */
export type PartLabel = 'full' | 'stacked' | 'beside' | 'tile' | 'under' | 'none';

const THINNEST_SLICE_PX = 1.5;
const TILE_FITS_PX = 28;

export function partLabelOf(part: BarPart, widthPx: number, size: ResourceSize): PartLabel {
  if (widthPx < THINNEST_SLICE_PX) return 'none';
  if (part.session === null) return widthPx < 140 ? 'none' : size === 's' ? 'beside' : 'full';
  if (size === 's' && widthPx >= part.amount.toFixed(1).length * 7 + 38) return 'beside';
  if (size !== 's' && widthPx >= 170) return 'full';
  if (size !== 's' && widthPx >= 32) return 'stacked';
  return widthPx >= TILE_FITS_PX ? 'tile' : 'under';
}

const UNDER_TILE_PX = 16;
const UNDER_STEP_PX = 20;

/** The left edges of the tiles below a bar: each under its slice's middle, pushed right until none touches the last. */
export function underTileLefts(middlesPx: readonly number[]): number[] {
  let free = -2;
  return middlesPx.map(middle => {
    const left = Math.max(free, middle - UNDER_TILE_PX / 2);
    free = left + UNDER_STEP_PX;
    return left;
  });
}

const CLOSEST_TICKS_PX = 6;

/** One tick a unit, or a doubled number of them where they would stand closer than can be told apart. */
export function rulerOf(total: number, strongEvery: number, widthPx: number): { at: number; strong: boolean }[] {
  if (widthPx <= 0) return [];
  let step = 1;
  while ((widthPx / total) * step < CLOSEST_TICKS_PX) step *= 2;
  const ticks = [];
  for (let at = step; at < total; at += step) ticks.push({ at, strong: at % strongEvery === 0 });
  return ticks;
}

const FREE_FROM_PX: Record<ResourceSize, number> = { s: 130, m: 90, w: 90 };
const FIGURE_CHARACTER_PX: Record<ResourceSize, number> = { s: 7, m: 9, w: 12.5 };
/** The longest unit and the room beside it, in characters. */
const UNIT_CHARACTERS = 9;

export const freeLabelFits = (widthPx: number, figure: string, size: ResourceSize): boolean =>
  widthPx >= Math.max(FREE_FROM_PX[size], (figure.length + UNIT_CHARACTERS) * FIGURE_CHARACTER_PX[size]);
