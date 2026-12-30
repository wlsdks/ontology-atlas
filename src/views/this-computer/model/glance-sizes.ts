/** `computer-columns`: under this the rows fold, and their lanes begin further left. */
const FOLDS_UNDER = 860;
const LANE_FROM = { full: 562, folded: 412 };
/** From the list's right edge to its lanes, and from a lane's ends to its first and last moment. */
const LANE_OFF_THE_END = 14;
const TIME_IN_LANE = 8;
/** Under it the times under the chart run into each other: the six of 5 minutes need the most. */
const LEAST_TIME = 300;
const TRACK = { full: 336, folded: 162 };
/** Beside a bar that takes the room of the chart: its name before it, and its figure after it. */
const BESIDE_TRACK = 76 + 130;

export interface GlanceSizes {
  isFolded: boolean;
  /** Too narrow for a chart that can be read: none is drawn, nor the lanes on its axis, and bars take their room. */
  isBarsOnly: boolean;
  /** Of the bars of this computer. */
  track: number;
  timeFrom: number;
  /** From the first moment to the last; 0 where no time is drawn. */
  timeWidth: number;
}

/** What a list `width` wide has room for; 0 is one that is not measured yet. */
export function glanceSizesOf(width: number): GlanceSizes {
  const isFolded = width > 0 && width < FOLDS_UNDER;
  const look = isFolded ? 'folded' : 'full';
  const timeFrom = LANE_FROM[look] + TIME_IN_LANE;
  const room = width - timeFrom - TIME_IN_LANE - LANE_OFF_THE_END;
  const isBarsOnly = isFolded && room < LEAST_TIME;
  return { isFolded, isBarsOnly, timeFrom, timeWidth: isBarsOnly ? 0 : Math.max(0, room), track: isBarsOnly ? Math.max(TRACK.folded, width - BESIDE_TRACK) : TRACK[look] };
}
