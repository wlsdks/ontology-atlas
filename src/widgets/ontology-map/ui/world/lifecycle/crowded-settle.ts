import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { MS } from "../../../flat-graph/agent/tween";

const NONE: ReadonlySet<string> = new Set();
/** The map counts as left alone once the person has not touched it for this long. */
export const HANDS_OFF_MS = MS.expressive;

/** What the wait asks of the map: whether an agent's turn runs, whether the person holds the map, and when they last touched it. */
export interface MapQuiet { now: number; turnRuns: boolean; held: boolean; lastTouchedAt: number }

/** How long until the map may be looked at again, 0 when a domain may settle now. */
export function settleWaitMs({ now, turnRuns, held, lastTouchedAt }: MapQuiet): number {
  if (turnRuns || held) return HANDS_OFF_MS;
  return Math.max(0, lastTouchedAt + HANDS_OFF_MS - now);
}

/**
 * The domains a save left no free place in, kept until the agent's turn is over and the person has
 * let the map be, then laid out again once. A save in between adds its own.
 */
export class CrowdedSettle {
  /** The domains the next build lays out afresh. */
  due: ReadonlySet<string> = NONE;
  private waiting = new Set<string>();
  private timer: CancelDelay | null = null;

  /** The world now drawn: `settled` is what it was laid out afresh for, which is not asked again. */
  drew(crowded: readonly string[], settled: ReadonlySet<string>, quiet: () => MapQuiet, settle: () => void): void {
    if (settled === this.due) this.due = NONE;
    for (const id of crowded) if (!settled.has(id)) this.waiting.add(id);
    this.look(quiet, settle);
  }

  /** The layout asked for the due domains gave none, so they keep the places they have. */
  gaveUp(settled: ReadonlySet<string>): void {
    if (settled === this.due) this.due = NONE;
  }

  stop(): void {
    this.timer?.();
    this.timer = null;
    this.waiting.clear();
    this.due = NONE;
  }

  private look(quiet: () => MapQuiet, settle: () => void): void {
    this.timer?.();
    this.timer = null;
    if (this.waiting.size === 0) return;
    const wait = settleWaitMs(quiet());
    if (wait > 0) {
      this.timer = pollAgain(() => this.look(quiet, settle), wait);
      return;
    }
    this.due = new Set([...this.due, ...this.waiting]);
    this.waiting.clear();
    settle();
  }
}
