import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import type { HeldHand } from '@/shared/lib/work-status/signals/step-trail';
import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';
import type { MonitorSession } from '@/widgets/work-monitor';

export interface SessionStep {
  session: MonitorSession;
  subagent: number | null;
  step: TrailStep;
  /** The step the session asks about: it has not begun, so nothing says it ran. */
  asked: boolean;
}

const handsOf = (session: MonitorSession, hands: ReadonlyMap<string, HeldHand>): HeldHand[] => {
  const pid = pidOfAgentKey(session.agent.key);
  return [...hands.values()].filter(hand => hand.pid === pid);
};

/** Every step of `sessions` that is still held, newest first. O(steps log steps). */
export function stepsOf(sessions: readonly MonitorSession[], hands: ReadonlyMap<string, HeldHand>): SessionStep[] {
  const all = sessions.flatMap(session => {
    const { ask, liftedBy } = session.agent;
    return handsOf(session, hands).flatMap(({ subagent, steps }) => {
      const asked = ask !== null && subagent === (liftedBy?.number ?? null) ? steps.findLast(step => step.endedAtMs === null) : undefined;
      return steps.map(step => ({ session, subagent, step, asked: step === asked }));
    });
  });
  return all.sort((a, b) => b.step.startedAtMs - a.step.startedAtMs || b.step.seq - a.step.seq);
}

const CHANGES: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READS: ReadonlySet<string> = new Set(['Read', 'Grep', 'Glob']);

export type StepDoes = 'command' | 'change' | 'read' | 'other';

export const doesOf = (tool: string): StepDoes => (tool === 'Bash' ? 'command' : CHANGES.has(tool) ? 'change' : READS.has(tool) ? 'read' : 'other');

/** A command that only waits says nothing of what ran. */
const WAITS: ReadonlySet<string> = new Set(['sleep', 'for', 'while', 'until', 'tail']);

export const isCommand = ({ step, asked }: SessionStep): boolean => step.tool === 'Bash' && !asked && !WAITS.has(step.line.words[0] ?? '');
