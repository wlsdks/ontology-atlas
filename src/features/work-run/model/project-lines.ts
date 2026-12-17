import { useEffect, useState } from 'react';

import type { NotMappedAreas } from '@/shared/lib/vault-document/not-mapped-areas';
import { widestMappedShare } from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';

import type { MappingFigures } from './mapping-run';

/** A project note's line: the note's slug and what its `Not mapped yet` line counts. */
export interface MappingProjectLine {
  project: string;
  figures: MappingFigures;
}

/** A project note as the page read it; null counts for a note without the line. */
export interface ProjectCounts {
  project: string;
  counts: Pick<NotMappedAreas, 'abilitiesUncovered' | 'abilitiesTotal'> | null;
}

/** The last question and its answer: the map's chip and the conversation's row ask the same one. */
let lastAsk: { key: string; answer: Promise<MappingProjectLine | null> } | null = null;

async function askWidest(lines: readonly ProjectCounts[]): Promise<MappingProjectLine | null> {
  const widest = await widestMappedShare(
    lines.map(({ counts }) => counts && { total: counts.abilitiesTotal, offMap: counts.abilitiesUncovered }),
  );
  const line = widest ? lines[widest.line] : undefined;
  if (!widest || !line?.counts) return null;
  const { abilitiesUncovered, abilitiesTotal } = line.counts;
  return { project: line.project, figures: { abilitiesUncovered, abilitiesTotal, share: widest.share } };
}

/**
 * The line with the most abilities off the map, the first on a tie, with its share as Rust states
 * it; null when no note counts any. Asks nothing when no note does, or when the counts are the last asked.
 */
export function widestProjectLine(lines: readonly ProjectCounts[]): Promise<MappingProjectLine | null> {
  if (!lines.some(({ counts }) => counts)) return Promise.resolve(null);
  const key = JSON.stringify(lines);
  if (lastAsk?.key !== key) {
    const answer = askWidest(lines);
    const ask = { key, answer };
    lastAsk = ask;
    answer.catch(() => {
      if (lastAsk === ask) lastAsk = null;
    });
  }
  return lastAsk.answer;
}

/**
 * `widestProjectLine` of the folder open now. New counts keep the line before them until theirs is
 * read; `undefined` until a folder's first is.
 */
export function useWidestProjectLine(
  folder: string | null,
  lines: readonly ProjectCounts[],
): MappingProjectLine | null | undefined {
  const [read, setRead] = useState<{ folder: string | null; line: MappingProjectLine | null } | null>(null);
  useEffect(() => {
    let current = true;
    const show = (line: MappingProjectLine | null) => {
      if (current) setRead((shown) => (shown?.folder === folder && shown.line === line ? shown : { folder, line }));
    };
    widestProjectLine(lines).then(show, () => show(null));
    return () => {
      current = false;
    };
  }, [folder, lines]);
  if (!lines.some(({ counts }) => counts)) return null;
  return read?.folder === folder ? read.line : undefined;
}
