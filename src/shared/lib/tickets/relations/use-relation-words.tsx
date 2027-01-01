import { useMemo, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { cn } from '@/shared/lib/cn';

import { standingOf } from '../ticket-standing';
import type { OutsideScopeTold } from '../use-tickets-outside-scope';
import { foldersApart } from './folders-apart';
import type { ListedLine } from './listed-lines';
import { keyOf } from './place-key';

export interface PlaceNamed {
  text: string;
  /** A path stands in its own letters and without quotes. */
  isPath: boolean;
  /** For a row that would cut the path to what another one is cut to. */
  short?: string;
}

const FOLDER_IN_SENTENCE = 'inline-block max-w-full break-words font-mono';
const FOLDER_IN_HEAD = 'text-terminal font-[var(--font-weight-emphasis)]';

/** The number of the ticket a line has, as `T-19`. */
export function ticketOfLine({ work }: Pick<ScopeLine, 'work'>): string | null {
  if (work.kind === 'on-it') return work.row.number;
  return work.kind === 'since' ? work.ticket : null;
}

/** What the places and the lines between them are called, in Tickets and beside the map; `placeName` names a place as the screen does. */
export function useRelationWords(placeName: (place: PartPlace) => string, told: OutsideScopeTold | null) {
  const t = useTranslations('tickets.relations');
  const standings = useTranslations('tickets.standing');
  const format = useFormatter();
  const shortNames = useMemo(() => foldersApart(foldersInRows(told)), [told]);
  // One object as long as it says the same, so that what is not touched is not drawn again.
  return useMemo(() => {
    const nameOf = (place: PartPlace): PlaceNamed => {
      const name = placeName(place);
      return place.kind === 'folder' && place.folder !== '' ? { text: `${name}/`, isPath: true } : { text: name, isPath: false };
    };
    const inSentence = ({ text, isPath }: PlaceNamed) => {
      const name = spelledOutInProse(text);
      return isPath ? name : t('quoted', { name });
    };
    const values = ({ from, to, changed, of }: ScopeLine) => ({ a: inSentence(nameOf(from)), b: inSentence(nameOf(to)), k: changed, n: of });
    const asItIs = (chunks: string) => chunks;
    const said = (line: ScopeLine): string => t.markup('said', { ...values(line), from: asItIs, to: asItIs });
    /** What came of a line, `null` where nobody had anything done about it. */
    const workSaid = ({ work }: ScopeLine): string | null => {
      if (work.kind === 'on-it') return t('onIt', { ticket: work.row.number, state: standings(standingOf(work.row)) });
      if (work.kind === 'none' || work.kind === 'barred') return null;
      if (work.of === 0 && work.untold > 0) return t('sinceUntoldHere', { ticket: work.ticket, n: work.untold });
      return work.of === 0 ? t('sinceNoneHere', { ticket: work.ticket }) : t.markup('since', { ticket: work.ticket, k: work.changed, n: work.of, press: asItIs });
    };
    return {
      nameOf,
      workSaid,
      /** The same for the opened line, with its ticket drawn by `ticket`. */
      sinceRich: ({ to, work }: ScopeLine, ticket: (chunks: ReactNode) => ReactNode): ReactNode => {
        if (work.kind !== 'since') return null;
        const drawn = { ticket: work.ticket, press: ticket };
        const b = inSentence(nameOf(to));
        if (work.of === 0) return work.untold > 0 ? t.rich('sinceUntold', { ...drawn, b, n: work.untold }) : t.rich('sinceNone', drawn);
        const said = t.rich('sinceSaid', { ...drawn, b, k: work.changed, n: work.of });
        return work.untold > 0 ? <>{said}. {t('sinceUntoldMore', { n: work.untold })}</> : said;
      },
      /** For a row or a box, which may cut it. */
      shortOf: (place: PartPlace): PlaceNamed => ({ ...nameOf(place), short: shortNames.get(keyOf(place)) }),
      inSentence: (place: PartPlace) => inSentence(nameOf(place)),
      /** The whole sentence of a line, for a voice. */
      said,
      /** The same in a list, after the number its row shows. */
      saidOfRow: (line: ListedLine): string => [line.number === null ? said(line) : `${line.number}. ${said(line)}`, workSaid(line)].filter(Boolean).join('. '),
      /** The same with its folders in their own letters. */
      saidRich: (line: ScopeLine, folderClassName = FOLDER_IN_HEAD): ReactNode => {
        const drawn = (place: PartPlace) => {
          const { isPath } = nameOf(place);
          return function InSentence(chunks: ReactNode) {
            return isPath ? <span className={cn(FOLDER_IN_SENTENCE, folderClassName)}>{chunks}</span> : chunks;
          };
        };
        return t.rich('said', { ...values(line), from: drawn(line.from), to: drawn(line.to) });
      },
      day: (moment: string) => format.dateTime(Date.parse(moment), { month: 'short', day: 'numeric' }),
      /** With its year: it may lie long back. */
      dayAndYear: (moment: string) => format.dateTime(Date.parse(moment), { dateStyle: 'long' }),
    };
  }, [placeName, shortNames, t, format, standings]);
}

/** The folders that stand beside each other: the ends of the lines, or the places of a few tickets. */
function foldersInRows(told: OutsideScopeTold | null): string[] {
  const standing = told?.standing;
  const lines = [...(standing?.kind === 'lines' ? [...standing.lines, ...standing.weaker] : []), ...(told?.calmer ?? [])];
  const few = standing?.kind === 'few' ? standing.tickets.flatMap(({ meantFor, wentTo }) => [...meantFor, ...(wentTo ?? []).map(({ place }) => place)])
    : [];
  return [...lines.flatMap(({ from, to }) => [from, to]), ...few].filter(({ kind }) => kind === 'folder').map(keyOf);
}

export type RelationWords = ReturnType<typeof useRelationWords>;
