import type { FileStep } from './file-step';
import type { TranscriptToolRow } from './group-events';

/** Fewer than this many finished reads stay as rows: a fold of two saves one line and hides two names. */
const READS_TO_FOLD = 3;

/** Reads of one kind of file, one after another: rows while they run, one line once the work moves on. */
export interface ReadStretch {
  kind: 'reads';
  /** The first row's id, so the stretch keeps its place while reads join it. */
  id: string;
  object: FileStep['object'];
  rows: readonly TranscriptToolRow[];
  /** The rows that stay rows: a read that failed, was refused, or never finished. */
  apart: ReadonlySet<TranscriptToolRow>;
  /** The distinct files the line stands for, in the order they were read. */
  paths: readonly string[];
  folded: boolean;
}

export type RunPart = ReadStretch | { kind: 'row'; row: TranscriptToolRow };

/** `movedOn` says something other than a call of this run came after it, or the turn is over. */
export function readStretches(rows: readonly TranscriptToolRow[], movedOn: boolean, declined: ReadonlySet<string>): RunPart[] {
  const parts: RunPart[] = [];
  let index = 0;
  while (index < rows.length) {
    const first = rows[index]!;
    if (first.step?.act !== 'read') {
      parts.push({ kind: 'row', row: first });
      index += 1;
      continue;
    }
    const { object } = first.step;
    let end = index + 1;
    while (end < rows.length && rows[end]!.step?.act === 'read' && rows[end]!.step?.object === object) end += 1;
    const stretch = rows.slice(index, end);
    const finished = stretch.filter(({ event }) => event.status === 'completed' && !declined.has(event.id));
    const folded = finished.length >= READS_TO_FOLD && (movedOn || end < rows.length);
    // A read still open is apart only once the others close, so no row changes its place before that.
    const isOpen = ({ event }: TranscriptToolRow) => !declined.has(event.id) && event.status !== 'failed' && event.status !== 'cancelled';
    parts.push({
      kind: 'reads',
      id: first.id,
      object,
      rows: stretch,
      apart: new Set(stretch.filter((row) => !finished.includes(row) && (folded || !isOpen(row)))),
      paths: [...new Set(finished.flatMap(({ step }) => step?.path ?? []))],
      folded,
    });
    index = end;
  }
  return parts;
}
