import { createContext } from 'react';

/**
 * Where a section stands in its chapter: the section that opens a chapter titles it at the chapter
 * step, every later section at the quieter block step. `DownloadPage` sets it per section, so a
 * section never needs to know its neighbours.
 */
export type SectionRank = 'chapter' | 'block';

export const SectionRankContext = createContext<SectionRank>('chapter');
