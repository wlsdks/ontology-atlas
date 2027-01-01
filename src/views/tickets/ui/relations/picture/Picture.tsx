import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefCallback, type RefObject } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { RowRead, TicketInTime } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { slideForPanel } from '../../../model/relations/picture/clear-of-panel';
import { farRow } from '../../../model/relations/picture/far-ends';
import { inView, stretchAt, type Stretch } from '../../../model/relations/picture/in-view';
import type { PictureLayout, PlacedTicket } from '../../../model/relations/picture/layout';
import { UNTAKEN_HEIGHT_PX } from '../../../model/relations/picture/measures';
import type { RewritesOf } from '../../../model/relations/picture/rewrites-of';
import { walkTo } from '../../../model/relations/picture/walk';
import type { TicketWords } from '../../use-ticket-words';
import { FarRows, type ShownFarRow } from './FarRows';
import { RewriteLines } from './RewriteLines';
import { DayRules, Ruler } from './Ruler';
import { SlimCount } from './SlimCount';
import { TimeTicket, type Emphasis } from './TimeTicket';
import { LABEL_OF_BODY, type PictureType } from './use-picture-type';
import { isOneLineOfStub, useTicketShown } from './use-ticket-shown';

/** The next older tickets are asked for while so much of the picture is left. */
const ASK_OLDER_FROM_PX = 600;
/** A ticket that is brought into view stands so far from the window's edge. */
const IN_VIEW_MARGIN_PX = 60;

/** The ticket in the picture, wherever it stands. */
export const ticketInPicture = (number: string): HTMLElement | null => document.querySelector(`[data-in-time="${CSS.escape(number)}"]`);

export interface PictureProps {
  layout: PictureLayout;
  /** The window over the picture. */
  scroller: RefObject<HTMLDivElement | null>;
  /** Has the window in hand, and gives it back the place it was left at. */
  keepScroll: RefCallback<HTMLDivElement>;
  windowPx: { width: number; height: number };
  type: PictureType;
  /** It ends now, and not at a day that was chosen. */
  isNow: boolean;
  clockNow: string;
  hasStrip: boolean;
  /** There are more tickets than come at once, so the ruler tells hours. */
  isLarge: boolean;
  /** No line can be told yet, so no ticket says more than another. */
  isFirstReading: boolean;
  /** Its lines came while it was looked at. */
  isArriving: boolean;
  tickets: ReadonlyMap<string, TicketInTime>;
  rows: readonly RowRead[];
  rewritesOf: (number: string) => RewritesOf;
  words: TicketWords;
  pressed: string | null;
  /** What the open panel speaks of; `null` while there is none. */
  lit: ReadonlySet<string> | null;
  pointed: string | null;
  /** Also of one that is not in the picture, and is only named there. */
  titleOf: (number: string) => string;
  onPress: (number: string) => void;
  /** The number of a far ticket was pressed, at the ticket `from`. */
  onNumber: (number: string, from: string) => void;
  /** The empty ground was pressed. */
  onGround: () => void;
  onNearEnd: () => void;
}

/** The tickets in time, those that ran at once side by side, and lines from later ones into the earlier ones they changed. */
export function Picture({ layout, scroller, keepScroll, windowPx, type, isNow, clockNow, hasStrip, isLarge, isFirstReading, isArriving, tickets, rows, rewritesOf, words, pressed, lit, pointed, titleOf, onPress, onNumber, onGround, onNearEnd }: PictureProps) {
  const t = useTranslations('tickets.relations.picture');
  const format = useFormatter();
  const { scale, style, measure } = type;
  const focus = useFocusIntent();
  const [stretch, setStretch] = useState<Stretch>(() => stretchAt(0, windowPx.height / scale));
  const [scrolledAside, setScrolledAside] = useState(0);
  const [focused, setFocused] = useState<string | null>(null);
  // What was open keeps its place among those drawn, so that the focus can go back to it.
  const [before, setBefore] = useState(pressed);
  if (pressed !== before) {
    setBefore(pressed);
    setFocused(pressed ?? before);
  }
  const { shown, untaken } = useTicketShown(tickets, rows, rewritesOf, words, measure);
  const nearEnd = useRef(onNearEnd);
  useLayoutEffect(() => {
    nearEnd.current = onNearEnd;
  });

  const heightPx = layout.height * scale;
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const look = () => {
      const next = stretchAt(element.scrollTop / scale, windowPx.height / scale);
      setStretch((before) => (before.from === next.from && before.to === next.to ? before : next));
      setScrolledAside(element.scrollLeft / scale);
      if (heightPx - element.scrollTop - element.clientHeight < ASK_OLDER_FROM_PX) nearEnd.current();
    };
    look();
    element.addEventListener('scroll', look, { passive: true });
    return () => element.removeEventListener('scroll', look);
  }, [scroller, scale, windowPx.height, heightPx]);

  /** The ticket whose number was pressed last; another object for another press. */
  const [going, setGoing] = useState<{ to: string } | null>(null);
  const arrivedFor = useRef(going);
  const isStill = usePrefersReducedMotion();
  // What was pressed elsewhere, or in an address, comes to stand where it can be seen.
  const broughtIn = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (pressed === null) broughtIn.current = null;
    const isGoing = going !== null && going.to === pressed && arrivedFor.current !== going;
    if (pressed === broughtIn.current && !isGoing) return;
    const place = pressed === null ? undefined : layout.tickets.find(({ ticket }) => ticket.number === pressed);
    if (!element || !place) return;
    // Once: from then on the person scrolls where they like, also as older tickets join.
    broughtIn.current = pressed;
    if (isGoing) {
      arrivedFor.current = going;
      element.scrollTo({ top: Math.max(0, place.y * scale - element.clientHeight / 3), behavior: isStill ? 'instant' : 'smooth' });
      return;
    }
    const [top, paper] = [place.y * scale, Math.min(place.paperPx * scale, element.clientHeight / 2)];
    const isSeen = top >= element.scrollTop && top + paper <= element.scrollTop + element.clientHeight;
    if (!isSeen) element.scrollTo({ top: Math.max(0, top - IN_VIEW_MARGIN_PX), behavior: 'instant' });
  }, [pressed, going, layout, scroller, scale, isStill]);

  const { tickets: placed, lines } = inView(layout, stretch, [focused, pressed]);
  const slidePx = lit === null ? 0 : slideForPanel(layout, { widthPx: windowPx.width / scale, scrolledPx: scrolledAside, hasStrip }, pressed, lit);
  const stop = [focused, pressed].find((number) => number !== null && (layout.tickets.some(({ ticket }) => ticket.number === number) || layout.untaken.some((each) => each.number === number))) ?? layout.untaken[0]?.number ?? layout.tickets[0]?.ticket.number;
  const joined = pressed === null ? null : rewritesOf(pressed);
  const linesWith = (number: string, form: PlacedTicket['form']): string | null => {
    const changed = joined?.by.find((each) => each.number === number) ?? joined?.of.find((each) => each.number === number);
    if (!changed?.isDrawn) return null;
    const words = t('lines', { n: changed.lines });
    return form !== 'wide' || isOneLineOfStub(words, layout.stubPx, measure) ? words : format.number(changed.lines);
  };
  const emphasisOf = (number: string, isOpen: boolean): Emphasis => {
    if (number === pressed) return 'pressed';
    if (lit !== null) return lit.has(number) ? 'lit' : 'dim';
    if (isOpen) return 'rest';
    const { by, of } = rewritesOf(number);
    return !isFirstReading && [...by, ...of].some(({ isDrawn }) => isDrawn) ? 'rest' : 'quiet';
  };
  const numberAt = (target: EventTarget) => (target instanceof Element ? target.closest<HTMLElement>('[data-in-time]')?.dataset.inTime : undefined);
  const emphasisIn = ({ ticket: { number, isOpen }, form }: PlacedTicket) => emphasisOf(number, isOpen && form !== 'slim');
  const tabsOf = (number: string) => tickets.get(number)?.leftForPerson ?? 0;
  const farRows = isFirstReading ? [] : placed.flatMap((place) => farRowsAt(place, { tabs: tabsOf(place.ticket.number), stubPx: layout.stubPx, pressed, isDim: emphasisIn(place) === 'dim', measure: (text) => measure(text) * LABEL_OF_BODY }));
  const mostTabs = new Map(farRows.filter(({ side }) => side === 'out').map(({ number, row }) => [number, row.mostTabs]));
  const press = ({ target }: MouseEvent) => {
    const far = target instanceof Element ? target.closest<HTMLElement>('[data-far-to], [data-far-more]')?.dataset : undefined;
    if (far?.farTo !== undefined && far.farFrom !== undefined) {
      const to = far.farTo;
      setGoing({ to });
      onNumber(to, far.farFrom);
      // It waits for the ticket where that is still to come, until the person does something else.
      return focus.focus(() => ticketInPicture(to), { preventScroll: true });
    }
    if (far?.farMore !== undefined) {
      const owner = far.farMore;
      if (owner !== pressed) onPress(owner);
      return focus.focus(() => ticketInPicture(owner), { preventScroll: true });
    }
    const number = numberAt(target);
    if (number === undefined) return onGround();
    setFocused(number);
    onPress(number);
  };
  const walk = (event: KeyboardEvent) => {
    const from = numberAt(event.target);
    if (from === undefined || event.altKey || event.metaKey || event.ctrlKey) return;
    const next = walkTo(layout, from, event.key);
    if (next === undefined) return;
    event.preventDefault();
    if (next === null) return;
    setFocused(next);
    focus.focus(() => ticketInPicture(next), { scroll: { block: 'nearest', inline: 'nearest' } });
  };
  return (
    <div ref={keepScroll} data-testid="tickets-picture-window" className="absolute inset-0 overflow-auto overscroll-contain outline-none [scrollbar-width:none]">
      {/* The list's tickets are buttons of their own; the ground around them only closes what they opened. */}
      <div data-arriving={isArriving || undefined} data-testid="tickets-picture" onClick={press} className="group/picture relative isolate overflow-y-clip" style={{ ...style, width: layout.width, height: layout.height }}>
        <DayRules layout={layout} isNow={isNow} byHour={isLarge} />
        <Ruler layout={layout} isNow={isNow} byHour={isLarge} clockNow={clockNow} isHeld={slidePx > 0 || scrolledAside > 0} />
        <div className={cn('absolute inset-0 transition-[translate] ease-[var(--motion-ease)]', lit === null ? 'duration-[var(--motion-base)]' : 'duration-[var(--motion-settle)]')} style={{ translate: slidePx === 0 ? 'none' : `${-slidePx}px` }}>
          <SlimCount layout={layout} type={type} windowPx={windowPx} hasStrip={hasStrip} />
          <ol aria-label={t('list')} onKeyDown={walk} onFocus={({ target }) => setFocused(numberAt(target) ?? null)}>
            {layout.untaken.map(({ number, x, y, width }) => {
              const title = tickets.get(number)?.title ?? '';
              return <TimeTicket key={number} number={number} title={title} name={untaken(number, title)} form="wide" x={x} y={y} width={width} height={UNTAKEN_HEIGHT_PX} paperPx={UNTAKEN_HEIGHT_PX} stubPx={layout.stubPx} titleLines={1} tabs={0} isVacant isWhole={false} standing="not-begun" since={null} took={null} lines={null} emphasis={emphasisOf(number, true)} isPointed={number === pointed} isStop={number === stop} />;
            })}
            {placed.map((place) => {
              const { ticket: { number, title, isOpen }, form, x, y, width, height, paperPx, titleLines } = place;
              return <TimeTicket key={number} number={number} title={title} {...shown(place, layout.stubPx)} form={form} x={x} y={y} width={width} height={height} paperPx={paperPx} stubPx={layout.stubPx} titleLines={titleLines} tabs={tabsOf(number)} mostTabs={mostTabs.get(number) ?? null} isWhole={isOpen} lines={linesWith(number, form)} emphasis={emphasisIn(place)} isPointed={number === pointed} isStop={number === stop} />;
            })}
          </ol>
          {isFirstReading ? null : <RewriteLines lines={lines} width={layout.width} height={layout.height} pressed={pressed} isDim={lit !== null} />}
          {farRows.length === 0 ? null : <FarRows rows={farRows} pressed={pressed} titleOf={titleOf} />}
        </div>
      </div>
    </div>
  );
}

/** The numbers under a ticket and over it, as many as fit there now. */
function farRowsAt({ ticket: { number, isOpen }, form, x, y, width, height, paperPx, farOut, farInto, hasLineUnder, hasLineOver }: PlacedTicket, { tabs, stubPx, pressed, isDim, measure }: { tabs: number; stubPx: number; pressed: string | null; isDim: boolean; measure: PictureType['measure'] }): ShownFarRow[] {
  if (form === 'slim') return [];
  return (['out', 'into'] as const).flatMap((side) => {
    const ends = side === 'out' ? farOut : farInto;
    if (ends.length === 0) return [];
    const row = farRow({ side, ends, first: pressed, form, width, stubPx, isWhole: isOpen, runsOn: paperPx < height, tabs, hasLine: side === 'out' ? hasLineUnder : hasLineOver, measure });
    return [{ number, x, y, paperPx, side, row, isOwnerPressed: number === pressed, isOwnerDim: isDim }];
  });
}
