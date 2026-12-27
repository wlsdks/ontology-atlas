import { asRecord } from '../adapter-json';
import { nextEventId, type TalkEvent } from '../conversation/talk-events';
import { rowTitle } from '../tool-calls/structured-tool-name';
import { readToolLocations } from '../tool-calls/tool-locations';
import { keepToolOutput } from '../tool-calls/tool-output';

export type ToolRow = Extract<TalkEvent, { kind: 'tool' }>;

/**
 * Whether `update` says that a failed command never ran, which Codex does of a refused one: its exit has no code. A command
 * that failed has its own, and one stopped while it ran has -1.
 */
function neverRan(update: Record<string, unknown>): boolean {
  const exit = asRecord(asRecord(update._meta).terminal_exit);
  return 'exit_code' in exit && exit.exit_code === null;
}

/** The row a `tool_call` opens. A call that arrives finished carries its answer here, not in a later update. */
export function toolRowOf(update: Record<string, unknown>, evidence: boolean): ToolRow {
  const kept = keepToolOutput(update.rawOutput, { evidence });
  const locations = readToolLocations(update.locations);
  return {
    kind: 'tool',
    id: typeof update.toolCallId === 'string' ? update.toolCallId : nextEventId(),
    title: rowTitle(update) ?? '',
    toolKind: typeof update.kind === 'string' ? update.kind : 'other',
    status: typeof update.status === 'string' ? update.status : 'pending',
    ...(update.status === 'failed' && neverRan(update) ? { refused: true as const } : {}),
    rawInput: update.rawInput,
    ...(locations.length > 0 ? { locations } : {}),
    rawOutput: kept.rawOutput,
    ...(kept.evidence ? { outputEvidence: kept.evidence } : {}),
  };
}
