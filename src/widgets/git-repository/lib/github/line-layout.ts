/** A column narrower than this has smaller marks. */
export const SLIM_UNDER = 520;
const STEP = 32;
const SLIM_STEP = 26;
const MOST_COMMITS = 36;
const LEAST_COMMITS = 4;

/** How many commits the line has room for. */
export const commitsOnLine = (room: number, isSlim: boolean, known: number): number =>
  Math.min(known, MOST_COMMITS, Math.max(LEAST_COMMITS, Math.floor(room / (isSlim ? SLIM_STEP : STEP))));

/** A gap this wide has room for its words; a narrower one holds the number alone. */
const ROOM_FOR_WORDS = 200;
/** From the tick to the press, past the middle of the newest commit, and the least a press takes. */
const GAP = { wide: { lead: 14, past: 12, least: 52 }, slim: { lead: 6, past: 10, least: 44 } } as const;

export interface Gap {
  /** The middle of the commit that was reached; `null` where that is older than the line. */
  tick: number | null;
  left: number;
  width: number;
  hasWords: boolean;
}

/** Where the press stands that holds the `behind` newest of `count` commits, each `step` wide. */
export function gapOnLine(behind: number, count: number, step: number, isSlim: boolean): Gap {
  const { lead, past, least } = GAP[isSlim ? "slim" : "wide"];
  const tick = behind < count ? (count - 0.5 - behind) * step : null;
  const left = tick === null ? step / 2 : tick + lead;
  const width = Math.max(least, (count - 0.5) * step + past - left);
  return { tick, left, width, hasWords: width >= ROOM_FOR_WORDS };
}
