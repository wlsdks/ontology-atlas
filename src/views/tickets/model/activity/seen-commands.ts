import type { AgentSessionRow, AgentStep, AgentSteps } from '@/shared/contract/work-status';
import { handKeyOf, type HeldHands } from '@/shared/lib/work-status/signals/step-trail';

export interface SeenCommand {
  hand: string;
  startedAtMs: number;
  /** As the agent wrote it; `null` where it was never seen whole. The words of a step leave out what follows a pipe. */
  command: string | null;
  /** `left-behind`: it ran in the background and is told of no more, so nothing says how it ended. */
  place: 'in-front' | 'behind' | 'left-behind';
}

export type SeenCommands = ReadonlyMap<string, SeenCommand>;

export const NONE_SEEN: SeenCommands = new Map();

/** Rust cuts a whole command at 4,096 characters: one this long may have lost its end. */
const MAY_BE_CUT_CHARS = 4_000;

/** The trail numbers its steps and a session's row does not, so a step is known by its hand, its start and its words. */
export const commandKeyOf = (hand: string, { startedAtMs, tool, line }: { startedAtMs: number; tool: string; line: { words: readonly string[] } }): string => JSON.stringify([hand, startedAtMs, tool, line.words]);

const wholeOf = ({ line: { full } }: AgentStep) => (full === null || full.length >= MAY_BE_CUT_CHARS ? null : full);

function stepsTold(rows: readonly AgentSessionRow[]): { hand: string; steps: AgentSteps }[] {
  return rows.flatMap(({ pid, steps, subagents }) => [
    ...(steps ? [{ hand: handKeyOf({ pid, subagent: null }), steps }] : []),
    ...(subagents?.running ?? []).flatMap((run) => (run.steps ? [{ hand: handKeyOf({ pid, subagent: run.number }), steps: run.steps }] : [])),
  ]);
}

/** What the rows tell now. Two steps that cannot be told apart have a command only where both have the same. */
function seenNow(rows: readonly AgentSessionRow[]): Map<string, SeenCommand> {
  const now = new Map<string, SeenCommand>();
  for (const { hand, steps } of stepsTold(rows)) {
    const behind = new Set(steps.background.map((step) => commandKeyOf(hand, step)));
    for (const step of [...steps.recent, ...steps.background]) {
      const key = commandKeyOf(hand, step);
      const command = wholeOf(step);
      const twin = now.get(key);
      now.set(key, { hand, startedAtMs: step.startedAtMs, command: twin && twin.command !== command ? null : command, place: behind.has(key) ? 'behind' : 'in-front' });
    }
  }
  return now;
}

const isSame = (one: SeenCommands, other: SeenCommands) => one.size === other.size && [...one].every(([key, { command, place }]) => other.get(key)?.command === command && other.get(key)?.place === place);

/**
 * The whole commands of the steps the page holds. A row tells those of an agent's last eight steps alone, so one told
 * before stays while the trail has its step, or is still to bring it. O(steps).
 */
export function seenAfter(held: SeenCommands, rows: readonly AgentSessionRow[], hands: HeldHands): SeenCommands {
  const now = seenNow(rows);
  const next = new Map(now);
  const inTrail = new Set([...hands].flatMap(([hand, { steps }]) => steps.map((step) => commandKeyOf(hand, step))));
  for (const [key, seen] of held) {
    const told = now.get(key);
    const place = seen.place === 'in-front' ? (told?.place ?? 'in-front') : told?.place === 'behind' ? 'behind' : 'left-behind';
    const newestInTrailMs = hands.get(seen.hand)?.steps.at(-1)?.startedAtMs;
    const isAwaited = newestInTrailMs !== undefined && seen.startedAtMs > newestInTrailMs;
    if (told || inTrail.has(key) || isAwaited) next.set(key, { ...seen, command: told ? told.command : seen.command, place });
  }
  return isSame(held, next) ? held : next;
}
