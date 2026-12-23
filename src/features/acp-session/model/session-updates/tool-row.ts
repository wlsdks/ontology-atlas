import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { rowTitle } from '../tool-calls/structured-tool-name';
import { readToolLocations } from '../tool-calls/tool-locations';
import { keepToolOutput } from '../tool-calls/tool-output';

export type ToolRow = Extract<AcpEvent, { kind: 'tool' }>;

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
    rawInput: update.rawInput,
    ...(locations.length > 0 ? { locations } : {}),
    rawOutput: kept.rawOutput,
    ...(kept.evidence ? { outputEvidence: kept.evidence } : {}),
  };
}

/**
 * The row with every field the update carries, not only its status: the adapter sends a pending row,
 * then its input in an update without one.
 */
export function withToolUpdate(row: ToolRow, update: Record<string, unknown>, evidence: boolean): ToolRow {
  const title = rowTitle(update);
  const kept = update.rawOutput !== undefined ? keepToolOutput(update.rawOutput, { evidence }) : null;
  // An update's list replaces the one before it, as ACP says of every list in an update.
  const locations = Array.isArray(update.locations) ? readToolLocations(update.locations) : null;
  return {
    ...row,
    ...(typeof update.status === 'string' ? { status: update.status } : {}),
    ...(title ? { title } : {}),
    ...(typeof update.kind === 'string' ? { toolKind: update.kind } : {}),
    ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
    ...(locations ? { locations: locations.length > 0 ? locations : undefined } : {}),
    ...(kept ? { rawOutput: kept.rawOutput, outputEvidence: kept.evidence ?? undefined } : {}),
  };
}
