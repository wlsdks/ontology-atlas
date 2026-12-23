import type { AcpEvent } from '@/features/acp-session';
import { stringHash } from '@/shared/lib/string-hash';

import { fileStepOf, isWikiPagePath, type FileStep } from './file-step';

type AcpWorkEvent = Extract<AcpEvent, { kind: 'thought' }>;

type AcpToolEvent = Extract<AcpEvent, { kind: 'tool' }>;

type AcpNoticeEvent = Extract<AcpEvent, { kind: 'notice' }>;

/** One drawn line of a tool run; `repeat` is how many identical calls were folded onto it (`REPEAT_THRESHOLD`). */
export interface TranscriptToolRow {
  /** The first call drawn here; the row keeps its place under it. */
  id: string;
  /** The call the row stands as: the latest write of a page written more than once. */
  event: AcpToolEvent;
  repeat: number;
  /** The call as a step on one file, for its words and the page it opens; null for any other call. */
  step: FileStep | null;
  /** The first page of a request whose pages the wiki's rule let through; the rule is said above it. */
  showsRule: boolean;
}

export type TranscriptItem =
  | { kind: 'event'; event: Exclude<AcpEvent, AcpWorkEvent | AcpToolEvent> }
  | { kind: 'workGroup'; id: string; events: AcpWorkEvent[] }
  /**
   * Consecutive tool calls, drawn as one block. Nothing is hidden: `count` is the calls that happened,
   * `rows` the lines that draw them; they differ only where identical calls folded onto a `×N` row.
   */
  | { kind: 'toolRun'; id: string; rows: TranscriptToolRow[]; count: number }
  /**
   * Two or more writes applied without review with only tool calls between them, drawn as one
   * line that counts them where the first one stood.
   */
  | { kind: 'appliedRun'; id: string; events: AcpNoticeEvent[] };

function isAppliedNotice(event: AcpEvent): event is AcpNoticeEvent {
  return event.kind === 'notice' && event.text === 'applied-without-review';
}

/** The applied-without-review notices that have another beside them, with only tool calls between. */
function appliedRunNotices(events: readonly AcpEvent[]): ReadonlySet<AcpEvent> {
  const members = new Set<AcpEvent>();
  let run: AcpEvent[] = [];
  const close = () => {
    if (run.length >= 2) for (const notice of run) members.add(notice);
    run = [];
  };
  for (const event of events) {
    if (isAppliedNotice(event)) run.push(event);
    else if (event.kind !== 'tool') close();
  }
  close();
  return members;
}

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
const repeatKeys = new WeakMap<AcpToolEvent, string>();

/**
 * Two calls are the same only when nothing a reader could act on differs: name (label), input
 * (target) and answer (outcome), so `nothing found` is never absorbed by neighbours that found
 * something. `id` is absent on purpose: it is unique per call and would make the fold unreachable.
 */
function repeatKey(event: AcpToolEvent): string {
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
function pageWritten(event: AcpToolEvent, step: FileStep | null): string | null {
  if (step?.object !== 'page' || step.act === 'read' || event.status === 'failed' || event.status === 'cancelled') return null;
  return step.path;
}

/**
 * Fold only runs that reach the threshold, and only while they are adjacent. A later identical
 * call after something else happened is a second attempt, not a repetition, so the run restarts.
 * One page is one row: adjacent writes of the same page share the first one's words and place, and
 * the row stands as its latest write does. A write that failed keeps its own row.
 */
function foldRepeats(events: readonly AcpToolEvent[], stepOf: (event: AcpToolEvent) => FileStep | null): Omit<TranscriptToolRow, 'showsRule'>[] {
  const rows: Omit<TranscriptToolRow, 'showsRule'>[] = [];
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

/** The file an unasked write names: its path in the Wiki, its bare name on any other screen. */
function fileOfNotice(event: AcpEvent): string | null {
  if (event.kind !== 'notice' || !event.detail) return null;
  if (event.text !== 'auto-allowed' && event.text !== 'applied-without-review') return null;
  return event.detail.normalize('NFC');
}

interface PageNotices {
  /** Notices whose page has a row of its own in the same request. */
  said: ReadonlySet<AcpEvent>;
  /** The page of an edit that names no file (Codex's "Editing files"), read from the notice that let it through. */
  named: ReadonlyMap<AcpToolEvent, string>;
  /** The first page write of each request in which the Wiki's rule answered for the person. */
  ruled: ReadonlySet<string>;
}

function readPageNotices(events: readonly AcpEvent[], folder: string | null): PageNotices {
  const said = new Set<AcpEvent>();
  const named = new Map<AcpToolEvent, string>();
  const ruled = new Set<string>();
  const readRequest = (request: readonly AcpEvent[]) => {
    const writes = request.flatMap((event, at) => {
      const step = event.kind === 'tool' ? fileStepOf(event, folder) : null;
      return event.kind === 'tool' && step && step.act !== 'read' ? [{ call: event, path: step.path, at }] : [];
    });
    if (writes.length === 0) return;
    let ruleAnswered = false;
    request.forEach((event, at) => {
      const file = fileOfNotice(event);
      if (file === null) return;
      const isSaid = writes.some((write) => {
        const page = write.path ?? named.get(write.call);
        return page !== undefined && isWikiPagePath(page) && (page === file || page.endsWith(`/${file}`));
      });
      if (!isSaid) {
        if (!isWikiPagePath(file)) return;
        const unnamed = writes.findLast((write) => write.at < at && write.path === null && !named.has(write.call));
        if (!unnamed) return;
        named.set(unnamed.call, file);
      }
      said.add(event);
      ruleAnswered ||= event.kind === 'notice' && event.text === 'auto-allowed';
    });
    const first = writes.find((write) => isWikiPagePath(write.path ?? named.get(write.call) ?? ''));
    if (ruleAnswered && first) ruled.add(first.call.id);
  };
  let start = 0;
  events.forEach((event, at) => {
    if (event.kind !== 'user') return;
    readRequest(events.slice(start, at));
    start = at;
  });
  readRequest(events.slice(start));
  return { said, named, ruled };
}

/**
 * Separates the answer from the agent's work stream. Consecutive thought chunks fold into one
 * disclosure, closed by any non-thought. Tool calls stand, consecutive ones forming a run; only
 * byte-identical repeats collapse onto one row with `×N`. Writes applied without review one after
 * another count on one line, and the tool calls between them stay one run. A wiki page written
 * unasked is its own row and draws no notice. A thought draws nothing here, so it parts no run.
 * A later user message starts a new group. `folder` is the open folder's root, for the paths.
 */
export function groupEvents(events: readonly AcpEvent[], folder: string | null = null): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  const { said, named, ruled } = readPageNotices(events, folder);
  const stepOf = (event: AcpToolEvent): FileStep | null => {
    const step = fileStepOf(event, folder);
    const page = named.get(event);
    return step && page ? { ...step, object: 'page', path: page } : step;
  };
  const appliedRunMembers = appliedRunNotices(events.filter((event) => !said.has(event)));
  let appliedRun: Extract<TranscriptItem, { kind: 'appliedRun' }> | null = null;
  let workGroup: Extract<TranscriptItem, { kind: 'workGroup' }> | null = null;
  let toolRun: { item: Extract<TranscriptItem, { kind: 'toolRun' }>; events: AcpToolEvent[] } | null =
    null;
  const closeRun = () => {
    if (!toolRun) return;
    toolRun.item.rows = foldRepeats(toolRun.events, stepOf).map((row) => ({ ...row, showsRule: ruled.has(row.id) }));
    toolRun.item.count = toolRun.events.length;
    toolRun = null;
  };

  for (const event of events) {
    if (said.has(event)) continue;
    if (isAppliedNotice(event) && appliedRunMembers.has(event)) {
      workGroup = null;
      if (appliedRun) {
        appliedRun.events.push(event);
      } else {
        appliedRun = { kind: 'appliedRun', id: event.id, events: [event] };
        out.push(appliedRun);
      }
      continue;
    }
    if (event.kind !== 'tool') appliedRun = null;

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
