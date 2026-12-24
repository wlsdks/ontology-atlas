import type { ChangedCode, FinishedWork, LastWorkRead } from '@/shared/contract/git';

/** A changed file, with the ids of every concept that cites it. */
export interface WorkFile extends ChangedCode {
  concepts: readonly string[];
}

export interface WorkFiles {
  cited: readonly WorkFile[];
  uncited: readonly WorkFile[];
}

export type LastWork =
  | { kind: 'found'; work: FinishedWork; files: WorkFiles }
  | Exclude<LastWorkRead, { kind: 'found' }>;

/** `citing` holds the concepts of each file of `files`, at the same place. */
export function filesByCitation(files: readonly ChangedCode[], citing: readonly (readonly string[])[]): WorkFiles {
  const cited: WorkFile[] = [];
  const uncited: WorkFile[] = [];
  files.forEach((file, at) => {
    const concepts = citing[at] ?? [];
    (concepts.length > 0 ? cited : uncited).push({ ...file, concepts });
  });
  return { cited, uncited };
}

/** What a person had open of one work; a newer work starts as nothing was pressed. */
export interface WorkReading {
  tip: string;
  /** The file the side pane tells of. */
  chosen: string | null;
  open: readonly string[];
  showsAllUncited: boolean;
}

/** `kept` for the work it was made on, else the first file open: one a concept cites when there is one. */
export function readingOf(kept: WorkReading | null, tip: string, { cited, uncited }: WorkFiles): WorkReading {
  if (kept?.tip === tip) return kept;
  const first = (cited[0] ?? uncited[0])?.path ?? null;
  return { tip, chosen: first, open: first === null ? [] : [first], showsAllUncited: false };
}

/** A press on `path`: it is the chosen file from then on, and its lines open or close. Every other file stays as it is, so no row moves above the press. */
export function pressed(reading: WorkReading, path: string): WorkReading {
  const open = reading.open.includes(path) ? reading.open.filter((other) => other !== path) : [...reading.open, path];
  return { ...reading, chosen: path, open };
}
