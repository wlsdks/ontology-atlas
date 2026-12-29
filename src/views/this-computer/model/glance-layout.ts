import type { Uses } from './glance';

/** Below this a figure reads 0.0, and no bar is drawn. */
export const NOTHING = 0.05;

/** Which of its two bars a column has, and where they begin from its middle: side by side, or one alone in the middle. */
export function barsOf({ cores, gb, coresShare }: Uses, bar: number): { cores: number | null; gb: number | null } {
  const hasCores = (cores ?? 0) >= NOTHING && coresShare !== null;
  const hasGb = gb >= NOTHING;
  if (hasCores && hasGb) return { cores: -bar - 1, gb: 1 };
  return { cores: hasCores ? -bar / 2 : null, gb: hasGb ? -bar / 2 : null };
}

/** Of this computer, whichever is more: a CPU column and a memory column of one height hold the same share. */
export const shareOf = ({ coresShare, gbShare }: Pick<Uses, 'coresShare' | 'gbShare'>): number => Math.max(coresShare ?? 0, gbShare);

/** The right side at its narrowest. */
const rightAtLeast = (width: number) => Math.min(RIGHT_AT_LEAST, width * 0.45);

/** From the window to the content of the page: the rail, the edge and the page's own sides. */
const WINDOW_BESIDE = 124;
const FOLDED = 100;
/** The press that counts the sessions without room. */
const MORE = 100;
const RIGHT_AT_LEAST = 640;
const FOOT = 22;
/** The heading of an area and the room for the figure over its tallest column. */
const HEAD = 75;
/** Under the ground of the programs: the line, a name, and the heading of the agents with the figure over them. */
const BETWEEN = 155;
const NAMES_UNDER = 72;
const DOOR = 150;
/** An idle computer keeps low columns instead of filling the page with nothing. */
const REACH_AT_LEAST = 0.1;

export interface Box {
  width: number;
  height: number;
}

export interface SessionWidth {
  key: string;
  isOpen: boolean;
  left: number;
  width: number;
}

export interface Widths {
  sessions: readonly SessionWidth[];
  gap: number;
  /** The sessions that have no room here, none ever cut, and where their count stands. */
  moreSessions: number;
  moreAt: number;
  sessionsRoom: number;
  right: { left: number; width: number };
  door: number;
  agents: number;
  /** How many columns each area has room for. */
  rooms: { kinds: number; programs: number; agents: number };
}

export interface FoldingSession {
  key: string;
  /** Said to be quiet for ten minutes, with nothing left running. */
  isQuiet: boolean;
  share: number;
}

const windowOf = (width: number) => width + WINDOW_BESIDE;
const openWidth = (width: number, count: number) => (count > 2 || windowOf(width) < 1512 ? 292 : 350);
const gapOf = (width: number, count: number): number => (openWidth(width, count) === 292 ? 36 : 48);

/**
 * Which sessions stand open: those `pressed`, then the others that work, the lightest folded first until the right side
 * keeps its room.
 */
export function openSessionsOf(sessions: readonly FoldingSession[], pressed: ReadonlySet<string>, width: number): string[] {
  const window = windowOf(width);
  const most = window < 1280 ? 1 : window < 1512 ? 2 : Infinity;
  const heaviest = sessions.filter(({ key, isQuiet }) => !isQuiet || pressed.has(key)).sort((a, b) => b.share - a.share);
  const gap = gapOf(width, sessions.length);
  const wide = openWidth(width, sessions.length);
  const rightWith = (open: number) => width - open * wide - (sessions.length - open) * FOLDED - sessions.length * gap;
  let open = heaviest.length;
  while (open > 1 && (open > most || rightWith(open) < RIGHT_AT_LEAST)) open -= 1;
  const canStand = Math.max(1, Math.floor((width - rightAtLeast(width)) / (wide + gap)));
  const kept = new Set([...[...pressed].reverse(), ...heaviest.map(({ key }) => key)].filter((key, index, all) => all.indexOf(key) === index).slice(0, Math.max(open, Math.min(pressed.size, canStand))));
  return sessions.filter(({ key }) => kept.has(key)).map(({ key }) => key);
}

/** The sessions in turns of what fits whole beside the press that counts the others: those that stand open and `lead` come in the first. */
function turnsOf(sessions: readonly string[], open: ReadonlySet<string>, lead: string | null, room: number, widthOf: (key: string) => number, gap: number): string[][] {
  const needed = sessions.reduce((sum, key) => sum + widthOf(key) + gap, -gap);
  if (needed <= room) return [[...sessions]];
  const rank = (key: string) => (open.has(key) ? 0 : key === lead ? 1 : 2);
  const turns: string[][] = [];
  let left = 0;
  for (const key of sessions.toSorted((a, b) => rank(a) - rank(b))) {
    if (turns.length === 0 || left + widthOf(key) + gap + MORE > room) {
      turns.push([]);
      left = 0;
    }
    turns.at(-1)!.push(key);
    left += widthOf(key) + gap;
  }
  return turns;
}

export function widthsOf(sessions: readonly string[], open: ReadonlySet<string>, width: number, lead: string | null = null, turn = 0): Widths {
  const window = windowOf(width);
  const gap = gapOf(width, sessions.length);
  const widthOf = (key: string) => (open.has(key) ? openWidth(width, sessions.length) : FOLDED);
  const turns = turnsOf(sessions, open, lead, width - rightAtLeast(width) - gap, widthOf, gap);
  const standing = new Set(turns[turn % Math.max(1, turns.length)]);
  const moreSessions = sessions.length - standing.size;
  let left = 0;
  const placed = sessions.filter((key) => standing.has(key)).map((key) => {
    const at = { key, isOpen: open.has(key), left, width: widthOf(key) };
    left += at.width + gap;
    return at;
  });
  const rightWidth = placed.length === 0 ? width : moreSessions > 0 ? rightAtLeast(width) : width - left;
  const sessionsRoom = width - rightWidth - (placed.length === 0 ? 0 : gap);
  const door = Math.max(window < 1280 ? 220 : 300, Math.round(rightWidth * (placed.length === 0 ? 0.36 : 0.44)));
  const agents = Math.max(0, rightWidth - gap - door);
  return {
    sessions: placed,
    gap,
    moreSessions,
    moreAt: left,
    sessionsRoom,
    right: { left: width - rightWidth, width: rightWidth },
    door,
    agents,
    rooms: {
      kinds: openWidth(width, sessions.length) === 292 ? 3 : 4,
      programs: window < 1280 ? 3 : window < 1512 ? 4 : window < 2200 ? 5 : 8,
      agents: Math.max(1, Math.floor(agents / 104)),
    },
  };
}

/** The share each area's scale reaches to. */
export interface Reach {
  sessions: number;
  programs: number;
  agents: number;
}
export const NO_REACH: Reach = { sessions: 0, programs: 0, agents: 0 };

/** The shares a scale may reach to, each about a quarter above the one before. */
const STEPS = [0.025, 0.032, 0.04, 0.05, 0.063, 0.08, 0.1, 0.125, 0.16, 0.2, 0.25, 0.32, 0.4, 0.5, 0.63, 0.8, 1];
/** How far under a step the tallest must stay before the scale comes down to it. */
const CLEARLY_UNDER = 1.1;
const stepOver = (share: number) => STEPS.find((step) => step >= share) ?? share;

/** Up at once, so that no column is cut; down only when every one of `peaks` is clearly under the lower step. */
export function reachAfter(before: Reach, peaks: readonly Reach[]): Reach {
  const next = (area: keyof Reach) => {
    const tallest = Math.max(0, ...peaks.map((peak) => peak[area]));
    if (tallest > before[area]) return stepOver(tallest);
    return Math.min(before[area], stepOver(tallest * CLEARLY_UNDER));
  };
  return { sessions: next('sessions'), programs: next('programs'), agents: next('agents') };
}

export interface Under {
  /** Lines of commands in the open session that has most; a folded one hangs its name there. */
  commands: number;
  hasSessions: boolean;
}

/** Heights from the top of the lower part, in px. */
export interface Heights {
  /** How high a share of 1 stands. */
  full: number;
  sessionsGround: number;
  programsGround: number;
  agentsHead: number;
  agentsGround: number;
  /** Two of one height. */
  doors: { ports: number; disk: number; height: number };
}

const DOOR_GAP = 12;

/** The largest scale at which every area has its tallest column, its figure and what hangs under it. */
export function heightsOf(box: Box, reach: Reach, { commands, hasSessions }: Under, over: Reach): Heights {
  const deep = Math.max(170, commands === 0 ? 116 : 86 + commands * 40) + FOOT;
  const sessionsGround = box.height - deep;
  const agentsGround = box.height - FOOT - NAMES_UNDER;
  const sessions = Math.max(REACH_AT_LEAST, reach.sessions);
  const programs = Math.max(REACH_AT_LEAST / 2, reach.programs);
  const agents = Math.max(REACH_AT_LEAST / 4, reach.agents);
  const room = agentsGround - HEAD - BETWEEN - over.programs - over.agents;
  const agentsAtLeast = Math.max(0, DOOR - NAMES_UNDER - 50);
  let full = room / (programs + agents);
  if (agents * full < agentsAtLeast) full = (room - agentsAtLeast) / programs;
  if (hasSessions) full = Math.min(full, (sessionsGround - HEAD - over.sessions) / sessions);
  full = Math.max(0, full);
  const slack = Math.max(0, room - programs * full - Math.max(agents * full, agentsAtLeast));
  const programsGround = HEAD + over.programs + programs * full + slack / 2;
  const agentsHead = programsGround + 71 + slack / 4;
  const half = (box.height - FOOT - agentsHead - DOOR_GAP) / 2;
  return { full, sessionsGround, programsGround, agentsHead, agentsGround, doors: { ports: agentsHead, disk: box.height - FOOT - half, height: half } };
}

export interface Bars {
  left: number;
  unit: number;
  bar: number;
}

/** Where column `index` of `count` stands in `width`. */
export function columnAt(width: number, count: number, index: number): Bars {
  const unit = width / Math.max(1, count);
  return { left: index * unit, unit, bar: Math.min(38, unit * 0.32) };
}

export interface Neighbour extends Uses {
  left: number;
  unit: number;
  bar: number;
}

export const ANSWER_WIDTH = 168;
const FIGURE_ROOM = 22;

export interface AnswerPlace {
  left: number;
  top: number;
  /** It has no room beside its column, so the columns make room over it. */
  isOver: boolean;
}

/** Beside the tallest column where nothing stands in its way, else over it. `edge` is where the area ends. */
export function answerPlace(columns: readonly Neighbour[], at: number, { full, ground, edge, height, stays }: { full: number; ground: number; edge: number; height: number; stays: boolean }): AnswerPlace {
  const { left, unit, bar, ...own } = columns[at]!;
  const middle = left + unit / 2;
  const top = ground - shareOf(own) * full;
  const bars = barsOf(own, bar);
  const isLowOnTheRight = bars.cores !== null && bars.gb !== null && own.gbShare <= 0.7 * shareOf(own);
  const beside = middle + (isLowOnTheRight ? 12 : (bars.gb ?? bars.cores ?? 0) + bar + 15);
  const isFree = beside + ANSWER_WIDTH <= edge && columns.every((other, index) =>
    index === at || other.left + other.unit / 2 - other.bar - 1 > beside + ANSWER_WIDTH || other.left < left || ground - shareOf(other) * full - FIGURE_ROOM > top + height);
  if (isFree && !stays) return { left: beside, top: top - 21, isOver: false };
  const from = Math.max(0, Math.min(middle - ANSWER_WIDTH / 2, edge - ANSWER_WIDTH));
  const under = columns.filter((other) => other.left < from + ANSWER_WIDTH && other.left + other.unit > from);
  const highest = Math.min(top, ...under.map((other) => ground - shareOf(other) * full));
  return { left: from, top: highest - FIGURE_ROOM - height - 4, isOver: true };
}
