import { cn } from '@/shared/lib/cn';

/** `fill`: the agents' share. `rest`: other programs. `act`: the one part to act on. */
export type LevelTone = 'fill' | 'rest' | 'act';

/** One run of a level, in the level's own unit (cores, bytes). */
export interface LevelPart {
  value: number;
  tone: LevelTone;
}

/** A cell's pitch and width in view units: the gap is a fifth of the pitch. */
const CELL_PITCH = 10;
const CELL_WIDTH = 8;
/** A segmented level's width in view units, and the seam each part leaves before the next. */
const SEGMENT_WIDTH = 1000;
const SEGMENT_SEAM = 12;
/** The narrowest part still drawn, so a small agent keeps its stripe. */
const SEGMENT_MIN = 6;

const TONES: readonly LevelTone[] = ['fill', 'rest', 'act'];

const TONE_CLASS: Readonly<Record<LevelTone, string>> = {
  fill: 'fill-[color:var(--workshop-level-fill)]',
  rest: 'fill-[color:var(--workshop-level-rest)]',
  act: 'fill-[color:var(--workshop-act)]',
};

/** What a level draws: its view width, the track and one path per tone (empty when unused). */
export interface LevelGeometry {
  width: number;
  track: string;
  tones: Record<LevelTone, string>;
}

const round = (value: number) => Math.round(value * 100) / 100;
const rect = (x0: number, x1: number) => `M${round(x0)} 0h${round(x1 - x0)}v1h${round(x0 - x1)}z`;

/** A value's x in a level of cells: whole cells, then the share of the next cell's width. */
function cellX(value: number): number {
  const whole = Math.floor(value);
  return whole * CELL_PITCH + (value - whole) * CELL_WIDTH;
}

/** The rects covering `[start, end)` cell units, one per cell touched. O(cells). */
function cellRun(start: number, end: number): string {
  let path = '';
  for (let cell = Math.floor(start); cell < end; cell += 1) {
    const x0 = cellX(Math.max(start, cell));
    const x1 = Math.min(end, cell + 1) === cell + 1 ? cell * CELL_PITCH + CELL_WIDTH : cellX(end);
    if (x1 > x0) path += rect(x0, x1);
  }
  return path;
}

/**
 * The geometry of a level against `capacity`. With `cells`, one cell per unit of capacity (a core
 * each) and parts fill cells in order; without, one continuous bar where each part is a segment
 * with a seam after it. Parts past the capacity are cut at it. O(parts + cells).
 */
export function levelGeometry(parts: readonly LevelPart[], capacity: number, cells: boolean): LevelGeometry {
  const tones: Record<LevelTone, string> = { fill: '', rest: '', act: '' };
  const units = Math.max(0, cells ? Math.round(capacity) : capacity);
  const width = cells ? Math.max(0, units * CELL_PITCH - (CELL_PITCH - CELL_WIDTH)) : SEGMENT_WIDTH;
  let track = '';
  if (cells) for (let cell = 0; cell < units; cell += 1) track += rect(cell * CELL_PITCH, cell * CELL_PITCH + CELL_WIDTH);
  else track = rect(0, SEGMENT_WIDTH);
  let start = 0;
  for (const part of parts) {
    const end = Math.min(units, start + Math.max(0, part.value));
    if (end > start && units > 0) {
      if (cells) tones[part.tone] += cellRun(start, end);
      else {
        const x0 = (start / units) * SEGMENT_WIDTH;
        tones[part.tone] += rect(x0, Math.max(x0 + SEGMENT_MIN, (end / units) * SEGMENT_WIDTH - SEGMENT_SEAM));
      }
    }
    start = end;
  }
  return { width, track, tones };
}

/**
 * The level form: a fill against its capacity, as cells (cores) or segments (memory). It carries no
 * figure; the figure with its capacity stands beside it as text.
 */
export function LevelBar({ parts, capacity, cells = false, className }: { parts: readonly LevelPart[]; capacity: number; cells?: boolean; className?: string }) {
  const geometry = levelGeometry(parts, capacity, cells);
  if (geometry.width === 0) return null;
  return (
    <svg
      aria-hidden
      data-level={cells ? 'cells' : 'segments'}
      viewBox={`0 0 ${geometry.width} 1`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={cn('block h-[var(--workshop-level-height)] w-full', className)}
    >
      <path d={geometry.track} className="fill-[color:var(--workshop-level-track)]" />
      {TONES.map(tone => (geometry.tones[tone] ? <path key={tone} data-level-tone={tone} d={geometry.tones[tone]} className={TONE_CLASS[tone]} /> : null))}
    </svg>
  );
}
