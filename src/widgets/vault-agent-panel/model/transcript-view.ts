import type { AgentEvent, AgentTurn } from '@/features/vault-agent';
import { toolLabel, VAULT_MCP_SERVER_NAME } from '@/features/acp-session';

import { conceptTitle, type ConceptName } from './concept-names';

/**
 * Whether each question shows the subject it was asked about: only when that subject differs from
 * the header's, and only on the first of a run of questions about it. O(questions).
 */
export function subjectEchoes(subjects: readonly (string | null)[], headerSubject: string | null): boolean[] {
  return subjects.map(
    (subject, index) => subject !== headerSubject && (index === 0 || subjects[index - 1] !== subject),
  );
}

export type ToolRowOutcome = 'running' | 'cancelled' | 'done' | 'failed' | 'waits';

export interface ToolRowView {
  id: string;
  /** A key under `acpChat.tool`, or null when the tool is outside the table and shows its name. */
  labelKey: string | null;
  rawLabel: string;
  /** Concept titles the call named, at most `TOOL_ROW_TITLES`, and their names in the same order. */
  titles: string[];
  slugs: string[];
  /** Named concepts beyond `titles`. */
  moreCount: number;
  /** What the call named when it named no concept the map holds. */
  fallback: string | null;
  outcome: ToolRowOutcome;
  /** Characters of the replies that went out with the next request, summed over a fold. */
  sentChars: number;
  /** Identical consecutive calls folded into this row. */
  repeat: number;
}

const TOOL_ROW_TITLES = 2;

type ToolLine = Extract<AgentEvent, { kind: 'toolLine' }>;

/** The concept names an argument list carries, in order, each once: strings and lists of strings. */
function namedConcepts(args: unknown, names: ReadonlyMap<string, ConceptName>): string[] {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return [];
  const found: string[] = [];
  const take = (value: unknown) => {
    if (typeof value === 'string' && names.has(value) && !found.includes(value)) found.push(value);
  };
  for (const value of Object.values(args as Record<string, unknown>)) {
    if (Array.isArray(value)) value.forEach(take);
    else take(value);
  }
  return found;
}

function outcomeOf(line: ToolLine, turnRunning: boolean): ToolRowOutcome {
  if (line.running) return turnRunning ? 'running' : 'cancelled';
  if (line.call.outcome === 'ok') return 'done';
  if (line.call.outcome === 'blocked-write') return 'waits';
  return 'failed';
}

function rowOf(line: ToolLine, names: ReadonlyMap<string, ConceptName>, turnRunning: boolean): ToolRowView {
  const label = toolLabel(`mcp__${VAULT_MCP_SERVER_NAME}__${line.call.name}`, VAULT_MCP_SERVER_NAME, line.call.args);
  const slugs = namedConcepts(line.call.args, names);
  const shown = slugs.slice(0, TOOL_ROW_TITLES);
  const titles = shown.map((slug) => conceptTitle(names, slug));
  return {
    id: line.call.id,
    labelKey: label.kind === 'known' ? label.text : null,
    rawLabel: label.text,
    titles,
    slugs: shown,
    moreCount: Math.max(0, slugs.length - TOOL_ROW_TITLES),
    fallback: slugs.length === 0 && line.call.target && !/^\d+ slugs?$/.test(line.call.target) ? line.call.target : null,
    outcome: outcomeOf(line, turnRunning),
    sentChars: line.call.sentChars,
    repeat: 1,
  };
}

function sameRow(a: ToolRowView, b: ToolRowView): boolean {
  return (
    a.rawLabel === b.rawLabel &&
    a.outcome === b.outcome &&
    a.fallback === b.fallback &&
    a.moreCount === b.moreCount &&
    a.titles.join('\n') === b.titles.join('\n')
  );
}

/** A run of tool lines as rows, identical consecutive calls folded to one row with a count. O(lines). */
export function toolRowsOf(
  lines: readonly ToolLine[],
  names: ReadonlyMap<string, ConceptName>,
  turnRunning: boolean,
): ToolRowView[] {
  const rows: ToolRowView[] = [];
  for (const line of lines) {
    const row = rowOf(line, names, turnRunning);
    const last = rows.at(-1);
    if (last && sameRow(last, row)) {
      rows[rows.length - 1] = { ...last, repeat: last.repeat + 1, sentChars: last.sentChars + row.sentChars };
    } else rows.push(row);
  }
  return rows;
}

/** The characters of what the agent read that went out this turn: the tool replies, not the instructions. */
export function readCharsOf(turn: AgentTurn): number {
  return turn.events.reduce((sum, event) => (event.kind === 'toolLine' ? sum + event.call.sentChars : sum), 0);
}

export const FINALIZE_TOOL = 'finalize_project_meaning';

/**
 * Whether a Build from code ended with its map unfinished, whatever ended it. The server finalizes
 * only a checked map whose code is connected, so a finalize that went through is what finished means.
 */
export function endedUnfinished(turn: AgentTurn): boolean {
  if (!turn.construction || turn.finalizeApplied) return false;
  if (turn.status === 'sending' || turn.status === 'running') return false;
  return !turn.events.some(
    (event) => event.kind === 'toolLine' && !event.running && event.call.name === FINALIZE_TOOL && event.call.outcome === 'ok',
  );
}

/** A turn's events with consecutive tool lines gathered into one run, in order. */
export type TranscriptPiece =
  | { kind: 'event'; event: Exclude<AgentEvent, ToolLine>; index: number }
  | { kind: 'tools'; lines: ToolLine[]; index: number };

export function piecesOf(events: readonly AgentEvent[]): TranscriptPiece[] {
  const pieces: TranscriptPiece[] = [];
  events.forEach((event, index) => {
    if (event.kind === 'toolLine') {
      const last = pieces.at(-1);
      if (last?.kind === 'tools') last.lines.push(event);
      else pieces.push({ kind: 'tools', lines: [event], index });
    } else pieces.push({ kind: 'event', event, index });
  });
  return pieces;
}
