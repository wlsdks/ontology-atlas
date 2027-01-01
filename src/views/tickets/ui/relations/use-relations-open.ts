import { useCallback, useMemo } from 'react';

import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';

import type { OpenedAddress } from '../../model/relations/opened-relation';
import { ticketInPicture } from './picture/Picture';

const TAB = '#tickets-tab-relations';
const find = (selector: string) => document.querySelector<HTMLElement>(`[data-testid="tickets-relations"] ${selector}`);
const openedHead = () => find('[data-opened-head]');
const headOf = (number: string) => find(`[data-opened-head="${CSS.escape(number)}"]`);
/** `null` until the lists stand there again: the address is written first. */
const inLists = (target: () => HTMLElement | null) => () => (find('[data-relations-lists]') === null ? null : (target() ?? find('[data-relation-group]') ?? listsPress()));
/** The press that opens the lists, and the tab where nothing is behind it any more. */
const listsPress = () => find('[data-testid="tickets-for-person"]') ?? document.querySelector<HTMLElement>(TAB);

/** What the panel shows: a ticket, or the lists, in which a line or a label can be opened. */
export type PanelOpen = { kind: 'ticket'; number: string } | { kind: 'lists' } | { kind: 'inLists' } | null;

/** One thing is open at a time. A line, a label and a ticket stand in the address, the lists are kept for this visit of the app. */
export function useRelationsOpen(root: string, asked: TicketsSearch, onShow: (opened: OpenedAddress) => void) {
  const focus = useFocusIntent();
  const [hasLists, setLists] = useArrivalMemory(`tickets:relations-lists:${root}`, false);
  const { ticket, line, about, view } = asked;
  const isInLists = line !== undefined || about !== undefined || view === 'left-again';
  const open = useMemo((): PanelOpen => (isInLists ? { kind: 'inLists' } : ticket !== undefined ? { kind: 'ticket', number: ticket } : hasLists ? { kind: 'lists' } : null), [isInLists, ticket, hasLists]);

  const close = useCallback(() => {
    setLists(false);
    onShow({});
  }, [setLists, onShow]);
  const backToLists = useCallback((lands: () => HTMLElement | null) => {
    setLists(true);
    onShow({});
    focus.focus(inLists(lands));
  }, [setLists, onShow, focus]);

  return {
    open,
    close,
    /** A ticket of the picture: it keeps the focus it got, and a second press closes it. */
    pressTicket: (number: string) => {
      if (open?.kind === 'ticket' && open.number === number) return close();
      setLists(false);
      onShow({ ticket: number });
    },
    /** A ticket from a row of the panel, whose row goes away with it. */
    showTicket: (number: string) => {
      setLists(false);
      onShow({ ticket: number });
      focus.focus(() => headOf(number));
    },
    /** A ticket by its number in the picture. One that is not there yet is told by the panel first. */
    showNumber: (number: string, isThere: boolean) => {
      setLists(false);
      onShow({ ticket: number });
      if (!isThere) focus.focus(() => headOf(number));
    },
    /** From a ticket back to the one its number was pressed at. */
    backTo: (number: string) => {
      close();
      focus.focus(() => ticketInPicture(number), { preventScroll: true });
    },
    pressLists: () => {
      if (open?.kind === 'lists' || open?.kind === 'inLists') return close();
      setLists(true);
      onShow({});
    },
    showLine: useCallback((key: string) => {
      onShow({ line: key });
      focus.focus(openedHead);
    }, [onShow, focus]),
    showGroup: (label: string) => {
      onShow({ about: label });
      focus.focus(openedHead);
    },
    /** One level: from a line or a label to the lists, and from the lists or a ticket to the picture, to what opened it. */
    stepBack: () => {
      if (open === null) return;
      if (open.kind === 'inLists') {
        const key = line ?? about;
        backToLists(() => (key === undefined ? null : find(`[data-relation="${CSS.escape(key)}"]`)));
        return;
      }
      close();
      focus.focus(() => (open.kind === 'ticket' ? ticketInPicture(open.number) : null) ?? listsPress());
    },
    /** The label is about to go, and its row with it. */
    settling: () => backToLists(() => null),
  };
}
