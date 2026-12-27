import { isToolLookup, TOOL_LOOKUPS, VAULT_MCP_SERVER_NAME, type TalkEvent, type ToolLabel } from '@/features/agent-talk';

import type { TalkTurnWork } from '../../ui/chat-panel/chat-panel-props';
import { turnActivity } from '../../ui/turn-activity';

/** One thing the agent did, in the words its transcript row uses. */
export interface AnswerStep {
  id: string;
  label: ToolLabel;
  /** What the step works on, as its transcript row names it: a file by its folder and name, or a command. */
  file: string | null;
  at: number;
  endedAt: number | null;
}

/** A turn that reads a large map reports hundreds of steps; a screen shows the last few. */
export const KEPT_STEPS = 20;

type ToolEvent = Extract<TalkEvent, { kind: 'tool' }>;

/**
 * Keeps a turn's steps from its two reports. The running activity names a step while it runs but
 * no tool call; the finished tool call is the only report of a step so short that it began and
 * ended between two draws. A lookup of its own tools is no step: it is not work on the document.
 */
export function createStepLog() {
  let steps: readonly AnswerStep[] = [];
  /** Steps a finished tool call already accounts for. */
  const settled = new Set<string>();
  let count = 0;

  const add = (label: ToolLabel, file: string | null, at: number, endedAt: number | null) => {
    count += 1;
    const step = { id: `step-${count}`, label, file, at, endedAt };
    steps = [...steps, step].slice(-KEPT_STEPS);
    return step;
  };
  const endOpen = (at: number) => {
    if (steps.some((step) => step.endedAt === null)) steps = steps.map((step) => (step.endedAt === null ? { ...step, endedAt: at } : step));
  };

  return {
    read: () => steps,
    working(work: Pick<TalkTurnWork, 'label' | 'target'>, at: number) {
      const label = work.label && !isToolLookup(work.label) ? work.label : null;
      const open = steps.findLast((step) => step.endedAt === null);
      if (open && label && open.label.text === label.text && open.file === work.target) return;
      endOpen(at);
      if (label) add(label, work.target, at, null);
    },
    toolEnded(event: ToolEvent, at: number) {
      if (TOOL_LOOKUPS.has(event.title)) return;
      const { label, target: file } = turnActivity([{ ...event, status: 'in_progress' }], -1, VAULT_MCP_SERVER_NAME, false);
      if (!label) return;
      const shown = steps.find((step) => !settled.has(step.id) && step.label.text === label.text && step.file === file);
      if (!shown) {
        settled.add(add(label, file, at, at).id);
        return;
      }
      settled.add(shown.id);
      if (shown.endedAt === null) steps = steps.map((step) => (step.id === shown.id ? { ...step, endedAt: at } : step));
    },
    end: endOpen,
  };
}
