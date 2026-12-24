import type { ChangedCode, FinishedWork, LastWorkRead } from '@/shared/contract/git';
import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import { isCited, marksOf, type ConceptMark } from './concept-mark';

/** A changed file, with every concept it touches by its id in the graph. */
export interface WorkFile extends ChangedCode {
  concepts: readonly ConceptMark[];
}

export interface WorkFiles {
  cited: readonly WorkFile[];
  /** No concept cites it, and one has its code nearest. */
  near: readonly WorkFile[];
  uncited: readonly WorkFile[];
  /** It could not be looked for, so nothing says whether a concept cites it. */
  notLookedAt: readonly WorkFile[];
}

export type LastWork =
  | { kind: 'found'; work: FinishedWork; files: WorkFiles }
  | Exclude<LastWorkRead, { kind: 'found' }>;

/** `answers` holds what the map says of each file of `files`, at the same place. */
export function filesByCitation(files: readonly ChangedCode[], answers: readonly FileAnswer[]): WorkFiles {
  const found = { cited: [] as WorkFile[], near: [] as WorkFile[], uncited: [] as WorkFile[], notLookedAt: [] as WorkFile[] };
  files.forEach((file, at) => {
    const answer = answers[at];
    const concepts = marksOf(answer, 'concept');
    const place = concepts.some(isCited) ? 'cited' : concepts.length > 0 ? 'near' : answer?.kind === 'not-looked-at' ? 'notLookedAt' : 'uncited';
    found[place].push({ ...file, concepts });
  });
  return found;
}

/** Every file, as the screen lists them. */
export const listedFiles = ({ cited, near, uncited, notLookedAt }: WorkFiles): readonly WorkFile[] => [...cited, ...near, ...uncited, ...notLookedAt];

/** What a person had open of one work; a newer work starts as nothing was pressed. */
export interface WorkReading {
  tip: string;
  /** The file the side pane tells of. */
  chosen: string | null;
  open: readonly string[];
  showsAllUncited: boolean;
}

/** `kept` for the work it was made on, else the first file open: one a concept cites when there is one. */
export function readingOf(kept: WorkReading | null, tip: string, files: WorkFiles): WorkReading {
  if (kept?.tip === tip) return kept;
  const first = listedFiles(files)[0]?.path ?? null;
  return { tip, chosen: first, open: first === null ? [] : [first], showsAllUncited: false };
}

/** A press on `path`: it is the chosen file from then on, and its lines open or close. Every other file stays as it is, so no row moves above the press. */
export function pressed(reading: WorkReading, path: string): WorkReading {
  const open = reading.open.includes(path) ? reading.open.filter((other) => other !== path) : [...reading.open, path];
  return { ...reading, chosen: path, open };
}
