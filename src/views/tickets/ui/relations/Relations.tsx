import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { AskedMap, TicketInTime, TicketsUnread } from '@/shared/contract/tickets';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useRelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { useOpenTicket } from '@/shared/lib/tickets/use-tickets';
import { useTicketsOfLine } from '@/shared/lib/tickets/use-tickets-of-line';
import { useTicketsOutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { isSettled, useTicketsOverTime } from '@/shared/lib/tickets/use-tickets-over-time';
import { WaitStage } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';

import { openedRelation, type OpenedAddress } from '../../model/relations/opened-relation';
import { isFirstReading } from '../../model/relations/picture/laid-pages';
import { STRIP_FROM_PX } from '../../model/relations/picture/measures';
import { rewritesIn } from '../../model/relations/picture/rewrites-of';
import type { TicketsRead } from '../../model/use-is-there';
import type { TicketWords } from '../use-ticket-words';
import { LeftAgain } from './panel/LeftAgain';
import { ListsPanel } from './panel/ListsPanel';
import { OpenedLine } from './panel/OpenedLine';
import { OnePaper, RelationsPanel } from './panel/RelationsPanel';
import { TicketPanel } from './panel/TicketPanel';
import { DayStrip, dayStartsBefore } from './picture/DayStrip';
import { Picture, ticketInPicture } from './picture/Picture';
import { PictureHead, type HeadSays } from './picture/PictureHead';
import { useBox, usePicture, type Picture as PictureMade } from './picture/use-picture';
import { usePictureType } from './picture/use-picture-type';
import { useRelationsOpen } from './use-relations-open';
import { pictureScrollKey, useMoveToTicket, useTimeWindow, type WayDown } from './use-time-window';

const PANEL = { role: 'tabpanel', id: 'tickets-tabpanel-relations', 'aria-labelledby': 'tickets-tab-relations' } as const;
/** More than come at once, so a map of the days is of use. */
const STRIP_FROM_TICKETS = 300;
const NO_DAYS: readonly string[] = [];
const NO_TICKETS: ReadonlySet<string> = new Set();

/** What the way back to this tab leads to: the name of what is open, else the ticket that was pressed. */
export function focusOfRelations(ticket: string | undefined): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="tickets-relations"] [data-opened-head]') ?? (ticket === undefined ? null : ticketInPicture(ticket));
}

interface RelationsProps {
  root: string;
  /** `undefined` while the window still opens one. */
  map: AskedMap | null | undefined;
  list: TicketsRead;
  nowMs: number;
  /** What the address, or the last visit, has open here. */
  asked: TicketsSearch;
  words: TicketWords;
  unread: (why: TicketsUnread, onAgain: () => void) => ReactNode;
  onShow: (opened: OpenedAddress) => void;
  onOpen: (number: string) => void;
  onMade: (number: string) => void;
  /** Shows a line where it stands on the map. */
  onMap: (line: string) => void;
}

/** One picture of the tickets in time: which ran at once, and which later one changed the code of which. What they have in common waits behind one press. */
export function Relations({ root, map, list, nowMs, asked, words, unread, onShow, onOpen, onMade, onMap }: RelationsProps) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  const scopes = useTranslations('topology.outside');
  const format = useFormatter();
  const panelId = useId();
  const { stamp, keeps } = list;
  const steps = useRelationsOpen(root, asked, onShow);
  const { open } = steps;
  const pressed = open?.kind === 'ticket' ? open.number : null;

  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const type = usePictureType();
  const { untilAt, moveTo, moveBack } = useTimeWindow(root);
  const hasStrip = box !== null && box.width >= STRIP_FROM_PX && list.rows.length + list.older > STRIP_FROM_TICKETS;
  const today = new Date(nowMs).toDateString();
  const dayStarts = useMemo(() => (hasStrip ? dayStartsBefore(Date.parse(today)) : NO_DAYS), [hasStrip, today]);
  const over = useTicketsOverTime(root, { untilAt, dayStarts, stamp });
  const { pages, readOlder } = over;
  const made = usePicture({ over, untilAt, box, scale: type.scale, hasStrip, measure: type.measure });
  const { picture, isArriving } = usePictureShown(made, untilAt);

  const tickets = useMemo(() => new Map(pages.flatMap(({ told }) => told.tickets.map((ticket) => [ticket.number, ticket] as const))), [pages]);
  const titles = useMemo(() => new Map(pages.flatMap(({ told }) => told.others.map(({ number, title }) => [number, title] as const))), [pages]);
  const rewritesOf = useMemo(() => rewritesIn(pages), [pages]);
  const opened = useOpenTicket(root, pressed, map ?? null);
  const isMissing = pressed !== null && made !== null && !made.layout.tickets.some(({ ticket }) => ticket.number === pressed) && !made.layout.untaken.some(({ number }) => number === pressed);
  /** The number that led to the open ticket: where it was pressed, and what the picture showed then. */
  const [cameBy, setCameBy] = useState<{ to: string; from: string; untilAt: string | null; scrollTop: number; pages: number; isLeft: boolean } | null>(null);
  // Until the address has no ticket any more, the one that is left must not draw the picture back to its time.
  if (cameBy?.isLeft && pressed === null) setCameBy(null);
  const isLeaving = cameBy !== null && cameBy.isLeft && cameBy.to === pressed;
  const isByNumber = cameBy !== null && !cameBy.isLeft && cameBy.to === pressed;
  const way = useMemo((): WayDown | null => {
    const told = pages.at(-1)?.told;
    return isByNumber && told !== undefined && cameBy.untilAt === untilAt ? { pagesRead: pages.length - cameBy.pages, oldestEndedAt: told.tickets.findLast(({ endedAt }) => endedAt !== null)?.endedAt ?? null, days: pages[0]!.told.days, hasOlder: told.hasOlder, readOlder } : null;
  }, [isByNumber, cameBy, pages, untilAt, readOlder]);
  useMoveToTicket(isMissing && !isLeaving ? pressed : null, opened.value, untilAt, moveTo, way);
  const showNumber = (to: string, from: string) => {
    setCameBy({ to, from, untilAt, scrollTop: scroller.current?.scrollTop ?? 0, pages: pages.length, isLeft: false });
    steps.showNumber(to, made?.layout.tickets.some(({ ticket }) => ticket.number === to) ?? false);
  };
  const showTicket = (number: string) => {
    setCameBy(null);
    steps.showTicket(number);
  };
  const pressTicket = (number: string) => {
    setCameBy(null);
    steps.pressTicket(number);
  };
  const stepBack = () => {
    if (!isByNumber) return steps.stepBack();
    setCameBy({ ...cameBy, isLeft: true });
    if (cameBy.untilAt === untilAt) scroller.current?.scrollTo({ top: cameBy.scrollTop, behavior: 'instant' });
    else moveBack(cameBy.untilAt);
    steps.backTo(cameBy.from);
  };

  const hasLists = open?.kind === 'lists' || open?.kind === 'inLists';
  const outside = useTicketsOutsideScope(root, hasLists ? map : undefined, stamp);
  const { last } = outside;
  const relation = useMemo(() => (open?.kind === 'inLists' ? openedRelation(asked, last?.told ?? null, keeps) : null), [open, asked, last, keeps]);
  const line = relation?.kind === 'line' ? relation.line : null;
  const behind = useTicketsOfLine(root, line && { key: line.key, from: line.from, to: line.to }, last?.map ?? null, stamp);
  const names = useRelationWords(words.place, last?.told ?? null);
  const isMapRead = last !== null && last.map !== null && !last.isMapUnread && last.told.map === 'read';
  const hasNumbered = last?.told.standing.kind === 'lines' && last.told.standing.lines.length > 0;
  const [pointed, setPointed] = useState<string | null>(null);
  const [lastLine, setLastLine] = useState<string | null>(null);
  if (line && line.key !== lastLine) setLastLine(line.key);

  const forPerson = pages[0]?.told.forPerson ?? null;
  const lit = useMemo((): ReadonlySet<string> | null => {
    if (open === null) return null;
    if (pressed !== null) {
      const { by, of } = rewritesOf(pressed);
      return new Set([...by, ...of].filter(({ isDrawn }) => isDrawn).map(({ number }) => number));
    }
    if (relation?.kind === 'group') return new Set(relation.group.lines.map(({ ticket }) => ticket));
    if (relation?.kind === 'line') return new Set((behind.read?.rows ?? []).map((read) => (read.kind === 'ticket' ? read.row.number : read.number)));
    return forPerson ? new Set(forPerson.lines.map(({ ticket }) => ticket)) : NO_TICKETS;
  }, [open, pressed, rewritesOf, relation, behind.read, forPerson]);

  const firstTold = pages[0]?.told;
  const isReading = firstTold !== undefined && isFirstReading(firstTold);
  const says: HeadSays = over.isStale ? 'stale' : firstTold === undefined ? null : pages.some(({ told }) => told.isGitUnread) ? 'gitUnread' : isReading ? 'reading' : pages.some(({ told }) => told.laterNotAsked > 0) ? 'laterNotAsked' : pages.some(({ told }) => told.rewrites.some(({ isDrawn }) => isDrawn)) ? 'why' : isSettled(firstTold) && !firstTold.hasOlder && untilAt === null ? 'none' : null;
  const readingSaid = useReadingSaid(says);
  const keepScroll = useKeptScroll(pictureScrollKey(root, untilAt), scroller);
  const closeOnGround = () => {
    if (open !== null) steps.close();
  };
  /** The opened ticket is of the time that is left. */
  const leaveFor = (next: string | null) => {
    if (pressed !== null) steps.close();
    moveTo(next);
  };
  const showDay = (startsAt: string) => {
    if (picture === null) return;
    const dayEndsMs = new Date(Date.parse(startsAt)).setHours(23, 59, 59, 999);
    const { clock, nowPx, topMs } = picture.layout;
    const oldest = picture.pages.at(-1)!.tickets.at(-1);
    if (oldest !== undefined && dayEndsMs >= oldest.endedMs && Date.parse(startsAt) <= topMs) scroller.current?.scrollTo({ top: (nowPx + clock.belowTop(Math.min(dayEndsMs, topMs))) * type.scale - nowPx * type.scale, behavior: 'instant' });
    else leaveFor(startsAt === dayStarts[0] ? null : new Date(dayEndsMs).toISOString());
  };
  const isLarge = (pages.at(-1)?.told.hasOlder ?? false) || (picture?.layout.tickets.length ?? 0) > STRIP_FROM_TICKETS;
  const litMs = hasStrip && pressed !== null && lit ? [...lit].flatMap((number) => tickets.get(number)?.beganAt ?? []).map((moment) => Date.parse(moment)) : [];
  const titleOf = useCallback((number: string) => tickets.get(number)?.title ?? titles.get(number) ?? '', [tickets, titles]);

  const label = open === null ? null : open.kind === 'ticket' ? open.number : relation?.kind === 'group' ? relation.group.about : relation?.kind === 'line' ? names.said(relation.line) : forPerson !== null && forPerson.count > 0 ? t('panel.forPersonTitle') : keeps.groups.length > 0 ? all('again.title') : scopes('title');
  // A line or a label that is no more leads to what there is now.
  const isLists = open?.kind === 'lists' || (open?.kind === 'inLists' && relation === null && (asked.line === undefined || last !== null));
  const panel =
    open === null ? null
    : open.kind === 'ticket' ? <TicketPanel key={open.number} number={open.number} told={tickets.get(open.number)} rewrites={rewritesOf(open.number)} titleOf={titleOf} ticketOf={(number: string): TicketInTime | undefined => tickets.get(number)} opened={opened} words={words} onTicket={showTicket} onList={onOpen} />
    : isLists ? <ListsPanel forPerson={forPerson} keeps={keeps} outside={outside} names={names} lastLine={lastLine} onTicket={showTicket} onPoint={setPointed} onGroup={steps.showGroup} onLine={steps.showLine} />
    : (
      <OnePaper>
        <div className="mb-2.5"><TextPress data-testid="tickets-relations-back" onClick={steps.stepBack}>{t('panel.back')}</TextPress></div>
        {relation?.kind === 'group' ? <LeftAgain key={relation.key} group={relation.group} root={root} onOpen={onOpen} onMade={onMade} onSettle={steps.settling} />
        : relation?.kind === 'line' ? <OpenedLine key={relation.key} line={relation.line} root={root} map={last?.map ?? null} hasMap={last?.told.map === 'read'} tickets={behind} names={names} onOpen={onOpen} onWritten={outside.askAgain} onMap={isMapRead && hasNumbered && relation.line.from.kind === 'concept' ? onMap : undefined} />
        : outside.unread ? <p role="status" className="text-body leading-body text-[color:var(--color-text-secondary)]">{all(`unread.${outside.unread}`)} <TextPress onClick={outside.askAgain}>{all('unread.again')}</TextPress></p> : <div className="relative h-40"><WaitStage mark="reading" delayed data-testid="tickets-relations-reading" announce={all('reading')} title={all('reading')} /></div>}
      </OnePaper>
    );

  return (
    <div {...PANEL} data-testid="tickets-relations" onClickCapture={focusPressed} onKeyDown={(event) => stepBackOnEscape(event, open !== null, stepBack)} className="flex min-h-0 flex-1 flex-col">
      <p role="status" data-testid="tickets-relations-says" className="sr-only">{readingSaid}</p>
      <PictureHead says={says} onReadAgain={over.askAgain} onNewest={untilAt === null ? null : () => leaveFor(null)} left={firstTold ? { forPerson: firstTold.forPerson.count, hasRepeated: keeps.groups.length > 0 } : null} isOpen={hasLists} panelId={panelId} onLeft={steps.pressLists} />
      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden">
        {over.unread ? <div className={PAGE_STAGE_FILL}>{unread(over.unread, over.askAgain)}</div> : picture === null || box === null ? <WaitStage mark="reading" delayed data-testid="tickets-picture-reading" title={all('reading')} /> : (
          <Picture layout={picture.layout} scroller={scroller} keepScroll={keepScroll} windowPx={box} type={type} isNow={picture.untilAt === null} clockNow={format.dateTime(nowMs, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} hasStrip={hasStrip} isLarge={isLarge} isFirstReading={isReading} isArriving={isArriving} tickets={tickets} rows={list.rows} rewritesOf={rewritesOf} words={words} pressed={pressed} lit={lit} pointed={pointed} titleOf={titleOf} onPress={pressTicket} onNumber={showNumber} onGround={closeOnGround} onNearEnd={over.readOlder} />
        )}
        {hasStrip && picture && box && firstTold && firstTold.days.length > 0 ? <DayStrip days={firstTold.days} layout={picture.layout} scroller={scroller} scale={type.scale} heightPx={box.height - 12} litMs={litMs} onDay={showDay} /> : null}
        <RelationsPanel id={panelId} label={label} hasStrip={hasStrip}>{panel}</RelationsPanel>
      </div>
    </div>
  );
}

/** The last picture until the next one is made, as the time it begins at is another; and whether lines came to one that stood without them. */
function usePictureShown(made: PictureMade | null, untilAt: string | null): { picture: (PictureMade & { untilAt: string | null }) | null; isArriving: boolean } {
  const [shown, setShown] = useState<{ made: PictureMade; untilAt: string | null; isArriving: boolean } | null>(null);
  if (made && shown?.made !== made) {
    const before = shown?.untilAt === untilAt ? shown.made : null;
    const isArriving = before !== null && !before.pages[0]!.isSettled && before.layout.lines.length === 0 && made.pages[0]!.isSettled && made.layout.lines.length > 0;
    setShown({ made, untilAt, isArriving: isArriving || (shown?.isArriving === true && before?.pages[0] === made.pages[0]) });
  }
  const standing = made ? { ...made, untilAt } : shown && { ...shown.made, untilAt: shown.untilAt };
  return { picture: standing, isArriving: shown?.isArriving ?? false };
}

/** What a voice is told: that lines are read, and what came of it. Nothing where they were there at once. */
function useReadingSaid(says: HeadSays): string {
  const t = useTranslations('tickets.relations.picture');
  const [hasWaited, setHasWaited] = useState(false);
  if (says === 'reading' && !hasWaited) setHasWaited(true);
  return hasWaited && says !== null && says !== 'stale' ? t(says) : '';
}

/** WebKit gives a button no focus for a press of the mouse, and then Escape would reach nothing here. What the press opens takes the focus after this. */
function focusPressed({ target }: MouseEvent) {
  const pressed = target instanceof Element ? target.closest<HTMLElement>('button') : null;
  if (pressed && document.activeElement !== pressed) pressed.focus({ preventScroll: true });
}

/** Typed words are left alone: closing the form would take them away. */
function stepBackOnEscape(event: KeyboardEvent, isOpen: boolean, stepBack: () => void) {
  if (event.key !== 'Escape' || !isOpen || isImeComposing(event)) return;
  if ((event.target as Element).closest('textarea, input')) return;
  event.preventDefault();
  event.stopPropagation();
  stepBack();
}
