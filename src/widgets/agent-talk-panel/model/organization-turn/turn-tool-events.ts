import type { TalkTurnCompletion } from '@/features/agent-talk';
import type { TurnToolEvent } from '@/features/work-run';

/** The tool calls a finished turn reported, as the work-run board counts them. */
export function turnToolEvents(completion: TalkTurnCompletion): TurnToolEvent[] {
  const tools: TurnToolEvent[] = [];
  for (const event of completion.events) {
    if (event.kind === 'tool') tools.push({ id: event.id, toolKind: event.toolKind, status: event.status, title: event.title, rawInput: event.rawInput });
  }
  return tools;
}
