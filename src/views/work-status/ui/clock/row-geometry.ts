import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

/**
 * Where each line of a Running row sits, in CSS pixels from the row's top: the unit is 4, a line
 * steps 24 (the body leading plus 4), a row breathes 16 above and below, and every lane runs 10
 * below its line's top, through the middle of its words.
 */
export const RUN_LINE_PX = 24;
export const RUN_PAD_PX = 16;
/** One line of body text. */
export const RUN_TEXT_PX = 20;
/** The axis row above the first row. */
export const RUN_AXIS_PX = 32;
const STRAND_BELOW_TOP_PX = 10;

/** A waiting row: the question with the name, the command, the answer. */
const WAIT_ROW_PX = 116;
/** Its lane runs through the question's line. */
const WAIT_STRAND_PX = 28;
/** Its silhouette tops out this far under the row's top: the question's line leaves no room above. */
const WAIT_SILHOUETTE_TOP_PX = 4;
/** The silhouette tops out this far under the row's top, over the name's words. */
const SILHOUETTE_TOP_PX = 20;

export interface RowGeometry {
  height: number;
  /** The lead's lane. */
  leadStrandY: number;
  /** The top of the line under the name that holds the step, or of the command in a waiting row. */
  stepTop: number;
  /** The top of each line after the step: subagents, the fold, then background jobs. */
  extraTops: number[];
  /** The silhouette's baseline and its tallest. */
  silhouetteBaseY: number;
  silhouetteHeight: number;
}

/**
 * Whether the lead's own line gives way: its step only waits on subagents, which the word beside
 * its name already says, so their lines or the fold take its place.
 */
export const leadLineDropped = (agent: Pick<RunningAgent, 'ask' | 'line' | 'subagents' | 'fold'>): boolean =>
  agent.ask === null && agent.line.kind === 'waitsForSubagents' && (agent.subagents.length > 0 || agent.fold !== null);

/**
 * A row's height is the number of lines it names, never a reserved count: a new command replaces
 * the words of its line, and only a subagent or job that starts or ends changes it.
 */
export function rowGeometryOf(agent: Pick<RunningAgent, 'ask' | 'lines' | 'line' | 'subagents' | 'fold'>): RowGeometry {
  const extra = Math.max(0, agent.lines - 1);
  const waiting = agent.ask !== null;
  const dropped = leadLineDropped(agent);
  const stepTop = RUN_PAD_PX + RUN_LINE_PX;
  const leadStrandY = waiting ? WAIT_STRAND_PX : stepTop + STRAND_BELOW_TOP_PX;
  const base = waiting ? WAIT_ROW_PX : RUN_PAD_PX * 2 + RUN_LINE_PX + RUN_TEXT_PX;
  const firstExtra = dropped ? stepTop : base - RUN_PAD_PX - RUN_TEXT_PX + RUN_LINE_PX;
  const top = waiting ? WAIT_SILHOUETTE_TOP_PX : SILHOUETTE_TOP_PX;
  return {
    height: base + (dropped ? extra - 1 : extra) * RUN_LINE_PX,
    leadStrandY,
    stepTop,
    extraTops: Array.from({ length: extra }, (_, index) => firstExtra + index * RUN_LINE_PX),
    silhouetteBaseY: leadStrandY - 1,
    silhouetteHeight: leadStrandY - 1 - top,
  };
}

/** The lane through a line whose top is `top`. */
export const strandOf = (top: number): number => top + STRAND_BELOW_TOP_PX;

/** The clock's width: its share of the panel, rounded to the unit of 4. */
export function figureWidthOf(panelWidth: number, share: number): number {
  return Math.max(0, Math.round((panelWidth * share) / 4) * 4);
}

/**
 * When an agent's wait began: its request's own time, else, for an agent started outside Atlas
 * whose steps are not read, its last sign of work, which is when it stopped to ask.
 */
export const waitStartOf = (agent: RunningAgent): number | null => (agent.ask ? (agent.ask.sinceMs ?? agent.lastSignAtMs) : null);
