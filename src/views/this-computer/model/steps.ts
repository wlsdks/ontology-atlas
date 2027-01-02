import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import { overAtOf, type HeldHand, type HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';
import { checkKeyOf, onlyWaits, outcomeOf, type CheckOutcome, type CheckRecord, type MonitorSession } from '@/widgets/work-monitor';

import { beganOf, waitsFrom } from './checks';

/** How a command that Atlas knows the kind of stands: it waits for its turn, it runs, or it is over. */
export type Going =
  | { is: 'waits'; sinceMs: number }
  | { is: 'runs'; sinceMs: number; waitedFromMs: number | null }
  | { is: 'over'; atMs: number; beganAtMs: number; waitedMs: number; outcome: CheckOutcome };

export interface SessionStep {
  session: MonitorSession;
  subagent: number | null;
  step: TrailStep;
  /** The step the session asks about: it has not begun, so nothing says it ran. */
  asked: boolean;
  /** `null` for what is no command of a known kind, and where nobody knows whether it still runs. */
  going: Going | null;
  /** When it ended, one in the background when it was really over; `null` while it goes on. */
  overAtMs: number | null;
}

const handsOf = (session: MonitorSession, hands: HeldHands): HeldHand[] => {
  const pid = pidOfAgentKey(session.agent.key);
  return [...hands.values()].filter(hand => hand.pid === pid);
};

/** What the record knows of the step, and before it has it, and for what is no check, such as an installation, the step alone. */
function goingOf(session: MonitorSession, subagent: number | null, step: TrailStep, record: CheckRecord): Going | null {
  if (step.line.kind === null || step.tool !== 'Bash') return null;
  const checks = record.get(session.key);
  const key = checkKeyOf(subagent, step);
  const live = checks?.running.find(check => check.key === key);
  if (live) return live.isWaiting ? { is: 'waits', sinceMs: waitsFrom(live) } : { is: 'runs', sinceMs: beganOf(live), waitedFromMs: live.cameAtMs === null ? null : live.waitedFromMs };
  const over = checks?.ended.find(check => check.key === key);
  if (over) return { is: 'over', atMs: over.endedAtMs, beganAtMs: over.beganAtMs, waitedMs: over.waitedMs ?? 0, outcome: over.outcome };
  const atMs = overAtOf(step);
  if (atMs !== null) return { is: 'over', atMs, beganAtMs: step.startedAtMs, waitedMs: 0, outcome: outcomeOf(step) };
  return step.behind === null ? { is: 'runs', sinceMs: step.startedAtMs, waitedFromMs: null } : null;
}

/** Every step of `sessions` that is still held, newest first. O(steps log steps). */
export function stepsOf(sessions: readonly MonitorSession[], hands: HeldHands, record: CheckRecord): SessionStep[] {
  const all = sessions.flatMap(session => {
    const { ask, liftedBy } = session.agent;
    return handsOf(session, hands).flatMap(({ subagent, steps }) => {
      const askedStep = ask !== null && subagent === (liftedBy?.number ?? null) ? steps.findLast(step => step.endedAtMs === null) : undefined;
      return steps.map((step): SessionStep => {
        const asked = step === askedStep;
        const going = asked ? null : goingOf(session, subagent, step, record);
        return { session, subagent, step, asked, going, overAtMs: going === null ? step.endedAtMs : going.is === 'over' ? going.atMs : null };
      });
    });
  });
  return all.sort((a, b) => b.step.startedAtMs - a.step.startedAtMs || b.step.seq - a.step.seq);
}

const CHANGES: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READS: ReadonlySet<string> = new Set(['Read', 'Grep', 'Glob']);

export type StepDoes = 'command' | 'change' | 'read' | 'other';

export const doesOf = (tool: string): StepDoes => (tool === 'Bash' ? 'command' : CHANGES.has(tool) ? 'change' : READS.has(tool) ? 'read' : 'other');

export const isCommand = ({ step, asked }: SessionStep): boolean => step.tool === 'Bash' && !asked && !onlyWaits(step);

/** When a command that failed ended; `null` for any other step. */
export const failedAtOf = (each: SessionStep): number | null => {
  const { going, step } = each;
  return isCommand(each) && (going?.is === 'over' ? going.outcome === 'failed' : step.failed) ? each.overAtMs : null;
};
