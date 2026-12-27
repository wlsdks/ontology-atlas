import type { TalkEvent } from '@/features/agent-talk';
import { stringHash } from '@/shared/lib/string-hash';

import { fileStepOf, type FileStep } from './file-step';

type WorkEvent = Extract<TalkEvent, { kind: 'thought' }>;

type TalkToolEvent = Extract<TalkEvent, { kind: 'tool' }>;

/** One drawn line of a tool run; `repeat` is how many identical calls were folded onto it (`REPEAT_THRESHOLD`). */
export interface TranscriptToolRow {
  /** The first call drawn here; the row keeps its place under it. */
  id: string;
  /** The call the row stands as: the latest write of a page written more than once. */
  event: TalkToolEvent;
  repeat: number;
  /** The call as a step on one file, for its words and the page it opens; null for any other call. */
  step: FileStep | null;
}

export type TranscriptItem =
  | { kind: 'event'; event: Exclude<TalkEvent, WorkEvent | TalkToolEvent> }
  | { kind: 'workGroup'; id: string; events: WorkEvent[] }
  /**
   * Consecutive tool calls, drawn as one block. Nothing is hidden: `count` is the calls that happened,
   * `rows` the lines that draw them; they differ only where identical calls folded onto a `×N` row.
   */
  | { kind: 'toolRun'; id: string; rows: TranscriptToolRow[]; count: number };

/**
 * Three is where a repeat stops being a step and becomes texture: two identical rows still read as
 * two events, while a third buries the next, different call. Folding a pair would cost a `×2` badge
 * to save one line.
 */
const REPEAT_THRESHOLD = 3;

/** Length and hash: tells two values apart without holding either (a slice would pin its parent). */
function fingerprint(value: unknown): string {
  if (value === undefined || value === null) return '-';
  let text: string;
  try {
    text = JSON.stringify(value) ?? '';
  } catch {
    text = String(value);
  }
  return `${text.length}:${stringHash(text)}`;
}

/** An event is replaced whenever its call changes, so a key cached per event never goes stale. */
const repeatKeys = new WeakMap<TalkToolEvent, string>();

/**
 * Two calls are the same only when nothing a reader could act on differs: name (label), input
 * (target) and answer (outcome), so `nothing found` is never absorbed by neighbours that found
 * something. `id` is absent on purpose: it is unique per call and would make the fold unreachable.
 */
function repeatKey(event: TalkToolEvent): string {
  const cached = repeatKeys.get(event);
  if (cached !== undefined) return cached;
  const key = JSON.stringify([
    event.title,
    event.toolKind,
    event.status,
    fingerprint(event.rawInput),
    fingerprint(event.rawOutput),
  ]);
  repeatKeys.set(event, key);
  return key;
}

/** A write of a wiki page that has not failed; the ones after it on the same page continue it. */
function pageWritten(event: TalkToolEvent, step: FileStep | null): string | null {
  if (step?.object !== 'page' || step.act === 'read' || event.status === 'failed' || event.status === 'cancelled') return null;
  return step.path;
}

/**
 * Fold only runs that reach the threshold, and only while they are adjacent. A later identical
 * call after something else happened is a second attempt, not a repetition, so the run restarts.
 * One page is one row: adjacent writes of the same page share the first one's words and place, and
 * the row stands as its latest write does. A write that failed keeps its own row.
 */
function foldRepeats(events: readonly TalkToolEvent[], stepOf: (event: TalkToolEvent) => FileStep | null): TranscriptToolRow[] {
  const rows: TranscriptToolRow[] = [];
  let index = 0;
  while (index < events.length) {
    const event = events[index]!;
    const step = stepOf(event);
    const page = pageWritten(event, step);
    let end = index + 1;
    if (page !== null) {
      while (end < events.length && pageWritten(events[end]!, stepOf(events[end]!)) === page) end += 1;
      rows.push({ id: event.id, event: events[end - 1]!, repeat: 1, step });
      index = end;
      continue;
    }
    const key = repeatKey(event);
    while (end < events.length && repeatKey(events[end]!) === key) end += 1;
    const run = end - index;
    if (run >= REPEAT_THRESHOLD) {
      rows.push({ id: event.id, event, repeat: run, step });
    } else {
      for (let at = index; at < end; at += 1) rows.push({ id: events[at]!.id, event: events[at]!, repeat: 1, step });
    }
    index = end;
  }
  return rows;
}

/**
 * Separates the answer from the agent's work stream. Consecutive thought chunks fold into one
 * disclosure, closed by any non-thought. Tool calls stand, consecutive ones forming a run; only
 * byte-identical repeats collapse onto one row with `×N`. A thought draws nothing here, so it parts no run.
 * A later user message starts a new group. `folder` is the open folder's root, for the paths.
 */
export function groupEvents(events: readonly TalkEvent[], folder: string | null = null): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  const stepOf = (event: TalkToolEvent) => fileStepOf(event, folder);
  let workGroup: Extract<TranscriptItem, { kind: 'workGroup' }> | null = null;
  let toolRun: { item: Extract<TranscriptItem, { kind: 'toolRun' }>; events: TalkToolEvent[] } | null =
    null;
  const closeRun = () => {
    if (!toolRun) return;
    toolRun.item.rows = foldRepeats(toolRun.events, stepOf);
    toolRun.item.count = toolRun.events.length;
    toolRun = null;
  };

  for (const event of events) {
    if (event.kind === 'user') {
      workGroup = null;
      closeRun();
      out.push({ kind: 'event', event });
      continue;
    }

    if (event.kind === 'thought') {
      if (!workGroup) {
        workGroup = { kind: 'workGroup', id: event.id, events: [] };
        out.push(workGroup);
      }
      workGroup.events.push(event);
      continue;
    }

    if (event.kind === 'tool') {
      workGroup = null;
      if (!toolRun) {
        const item: Extract<TranscriptItem, { kind: 'toolRun' }> = {
          kind: 'toolRun',
          id: event.id,
          rows: [],
          count: 0,
        };
        toolRun = { item, events: [] };
        out.push(item);
      }
      toolRun.events.push(event);
      continue;
    }

    workGroup = null;
    closeRun();
    out.push({ kind: 'event', event });
  }

  closeRun();
  return out;
}
