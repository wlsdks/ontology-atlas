import { useMemo, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';

import { foldersApart } from '../../model/relations/folders-apart';
import type { ListedLine, OutsideScopeTold } from '../../model/relations/opened-relation';
import { keyOf } from '../../model/relations/place-key';
import type { TicketWords } from '../use-ticket-words';

export interface PlaceNamed {
  text: string;
  /** A path stands in its own letters and without quotes. */
  isPath: boolean;
  /** For a row that would cut the path to what another one is cut to. */
  short?: string;
}

const FOLDER_IN_SENTENCE = 'inline-block max-w-full break-words font-mono text-terminal font-[var(--font-weight-emphasis)]';

/** What the places, the lines and the days of Relations are called. */
export function useRelationWords(placeNamed: TicketWords['place'], told: OutsideScopeTold | null) {
  const t = useTranslations('tickets.relations');
  const format = useFormatter();
  const shortNames = useMemo(() => foldersApart(foldersInRows(told)), [told]);
  // One object as long as it says the same, so that what is not touched is not drawn again.
  return useMemo(() => {
    const nameOf = (place: PartPlace): PlaceNamed => {
      const name = placeNamed(place);
      return place.kind === 'folder' && place.folder !== '' ? { text: `${name}/`, isPath: true } : { text: name, isPath: false };
    };
    const inSentence = ({ text, isPath }: PlaceNamed) => (isPath ? text : t('quoted', { name: text }));
    const values = ({ from, to, changed, of }: ScopeLine) => ({ a: inSentence(nameOf(from)), b: inSentence(nameOf(to)), k: changed, n: of });
    const asItIs = (chunks: string) => chunks;
    const said = (line: ScopeLine): string => t.markup('said', { ...values(line), from: asItIs, to: asItIs });
    return {
      nameOf,
      /** For a row or a box, which may cut it. */
      shortOf: (place: PartPlace): PlaceNamed => ({ ...nameOf(place), short: shortNames.get(keyOf(place)) }),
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
      dayAndYear: (moment: string) => format.dateTime(Date.parse(moment), { dateStyle: 'long' }),
    };
  }, [placeNamed, shortNames, t, format]);
}

/** The folders that stand beside each other: the ends of the lines, or the places of a few tickets. */
function foldersInRows(told: OutsideScopeTold | null): string[] {
  const standing = told?.standing;
  const places = standing?.kind === 'lines' ? [...standing.lines, ...standing.weaker].flatMap(({ from, to }) => [from, to])
    : standing?.kind === 'few' ? standing.tickets.flatMap(({ meantFor, wentTo }) => [...meantFor, ...(wentTo ?? []).map(({ place }) => place)])
    : [];
  return places.filter(({ kind }) => kind === 'folder').map(keyOf);
}

export type RelationWords = ReturnType<typeof useRelationWords>;
