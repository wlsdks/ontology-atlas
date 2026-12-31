import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';

import type { ListedLine } from '../../model/relations/opened-relation';
import type { TicketWords } from '../use-ticket-words';

export interface PlaceNamed {
  text: string;
  /** A path stands in its own letters and without quotes. */
  isPath: boolean;
}

const FOLDER_IN_SENTENCE = 'inline-block max-w-full break-words font-mono text-terminal font-[var(--font-weight-emphasis)]';

/** What the places, the lines and the days of Relations are called. */
export function useRelationWords(words: TicketWords) {
  const t = useTranslations('tickets.relations');
  const format = useFormatter();
  const nameOf = (place: PartPlace): PlaceNamed => {
    const name = words.place(place);
    return place.kind === 'folder' && place.folder !== '' ? { text: `${name}/`, isPath: true } : { text: name, isPath: false };
  };
  const inSentence = ({ text, isPath }: PlaceNamed) => (isPath ? text : t('quoted', { name: text }));
  const values = ({ from, to, changed, of }: ScopeLine) => ({ a: inSentence(nameOf(from)), b: inSentence(nameOf(to)), k: changed, n: of });
  const asItIs = (chunks: string) => chunks;
  const said = (line: ScopeLine): string => t.markup('said', { ...values(line), from: asItIs, to: asItIs });
  return {
    nameOf,
    inSentence: (place: PartPlace) => inSentence(nameOf(place)),
    /** The whole sentence of a line, for a voice. */
    said,
    /** The same in a list, after the number its row shows. */
    saidOfRow: (line: ListedLine): string => (line.number === null ? said(line) : `${line.number}. ${said(line)}`),
    /** The same with its folders in their own letters. */
    saidRich: (line: ScopeLine): ReactNode => {
      const drawn = (place: PartPlace) => {
        const { isPath } = nameOf(place);
        return function InSentence(chunks: ReactNode) {
          return isPath ? <span className={FOLDER_IN_SENTENCE}>{chunks}</span> : chunks;
        };
      };
      return t.rich('said', { ...values(line), from: drawn(line.from), to: drawn(line.to) });
    },
    day: (moment: string) => format.dateTime(Date.parse(moment), { month: 'short', day: 'numeric' }),
    /** With its year: it may lie long back. */
    dayAndYear: (moment: string) => format.dateTime(Date.parse(moment), { dateStyle: 'medium' }),
  };
}

export type RelationWords = ReturnType<typeof useRelationWords>;
