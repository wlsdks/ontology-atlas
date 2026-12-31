import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AskedMap, KeepsBeingLeft, TicketsUnread } from '@/shared/contract/tickets';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { linesOf } from '@/shared/lib/tickets/relations/listed-lines';
import { useRelationWords, type RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { useTicketsOfLine } from '@/shared/lib/tickets/use-tickets-of-line';
import { useTicketsOutsideScope, type OutsideScope, type OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { Button, CloseButton, WaitStage } from '@/shared/ui';
import { Area } from '@/shared/ui/surfaces/area';
import { PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';

import { openedRelation, type OpenedRelation, type OpenedAddress } from '../../model/relations/opened-relation';
import type { TicketWords } from '../use-ticket-words';
import { AllParts } from './AllParts';
import { FewTickets } from './FewTickets';
import { LeftAgain, LeftAgainRows } from './LeftAgain';
import { CalmerRows, LineRows } from './LineRows';
import { OpenedLine } from './OpenedLine';
import { OpenedPart } from './OpenedPart';
import { fewSaid, OutsideHead } from './OutsideHead';
import { Picture } from './Picture';
import { useOpening } from './use-opening';
import { PointedLine } from './Wires';

const PANEL = { role: 'tabpanel', id: 'tickets-tabpanel-relations', 'aria-labelledby': 'tickets-tab-relations' } as const;
const IN_PANEL = '[data-testid="tickets-relations"]';

/** What the way back to this tab leads to: the row of what is open, else its name, else the ticket that was pressed. */
export function focusOfRelations(ticket: string | undefined): HTMLElement | null {
  const found = (selector: string) => document.querySelector<HTMLElement>(`${IN_PANEL} ${selector}`);
  return found('[data-relation][data-opened]') ?? found('[data-opened-head]') ?? (ticket === undefined ? null : found(`[data-few-row="${ticket}"]`));
}

interface RelationsProps {
  root: string;
  /** `undefined` while the window still opens one. */
  map: AskedMap | null | undefined;
  stamp: string;
  keeps: KeepsBeingLeft;
  /** What the address, or the last visit, has open here. */
  asked: TicketsSearch;
  words: TicketWords;
  unread: (why: TicketsUnread, onAgain: () => void) => ReactNode;
  onShow: (opened: OpenedAddress) => void;
  onOpen: (number: string) => void;
  onMade: (number: string) => void;
  onList: () => void;
  /** Shows a line where it stands on the map. */
  onMap: (line: string) => void;
}

/** What the tickets have in common: at the left what often happens, and beside it its picture and the one thing opened. */
export function Relations({ root, map, stamp, keeps, asked, words, unread, onShow, onOpen, onMade, onList, onMap }: RelationsProps) {
  const t = useTranslations('tickets.relations');
  const linesTitle = useTranslations('topology.outside')('title');
  const outside = useTicketsOutsideScope(root, map, stamp);
  const { last } = outside;
  const told = last?.told ?? null;
  const { numbered, settling: withTicket, weaker, calmer, beyond } = useMemo(() => linesOf(told), [told]);
  const unnumbered = useMemo(() => [...withTicket, ...weaker, ...calmer], [withTicket, weaker, calmer]);
  const opened = useMemo(() => openedRelation(asked, told, keeps), [asked, told, keeps]);
  const behind = useTicketsOfLine(root, askedOf(opened), last?.map ?? null, stamp);
  const names = useRelationWords(words.place, told);
  const isMapRead = last !== null && last.map !== null && !last.isMapUnread && last.told.map === 'read';
  const all = useMemo(() => [...numbered, ...withTicket, ...weaker], [numbered, withTicket, weaker]);
  const [pointed, setPointed] = useState<string | null>(null);
  const [text, setText] = useState('');

  const list = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(list);
  const isStacked = usePageFolds('fold');
  const { panel, area, press, close, settling } = useOpening({ opened, isStacked, onShow });
  const pressLine = useCallback((key: string) => press('line', key), [press]);
  const pressPart = useCallback((key: string) => press('part', key), [press]);

  const says = useSaid(opened, outside, names);
  const kind = told?.standing.kind ?? null;
  const isStage = kind === null || kind === 'none-merged' || kind === 'none-lately';
  const isGroup = opened?.kind === 'group';
  const stage = isStage && !isGroup ? <StageOf outside={outside} names={names} unread={unread} onList={onList} /> : null;
  const hasList = !isStage || keeps.groups.length > 0;
  return (
    <div {...PANEL} ref={panel} data-testid="tickets-relations" data-standing={kind ?? undefined} onKeyDown={(event) => closeOnEscape(event, opened !== null, close)} className="relative flex min-h-0 flex-1 @max-fold/page:flex-col @max-fold/page:overflow-y-auto">
      <p role="status" data-testid="tickets-relations-says" className="sr-only">{says}</p>
      {!hasList ? <div className={PAGE_STAGE_FILL}>{stage}</div> : (
        <>
          <div ref={list} data-testid="tickets-relations-list" style={isStacked ? undefined : scrollEdgeMask(edges)} className="flex w-90 min-w-0 flex-none flex-col overflow-y-auto overscroll-contain pb-5 pt-1 [scrollbar-width:none] @max-fold/page:w-full @max-fold/page:overflow-visible @wide/page:w-100 @min-[1540px]/page:w-110 @min-[1840px]/page:w-120">
            {last && !isStage ? <OutsideHead last={last} isStale={outside.isStale} names={names} /> : null}
            {numbered.length > 0 ? <LineRows numbered={numbered} settling={withTicket} weaker={weaker} beyond={beyond} label={linesTitle} opened={opened?.kind === 'line' ? opened.key : null} pointed={pointed} names={names} onPress={pressLine} onPoint={setPointed} /> : null}
            {calmer.length > 0 ? <CalmerRows lines={calmer} opened={opened?.kind === 'line' ? opened.key : null} pointed={pointed} names={names} onPress={pressLine} onPoint={setPointed} /> : null}
            {keeps.groups.length > 0 ? <LeftAgainRows groups={keeps.groups} opened={isGroup ? opened.group : undefined} onChoose={(about) => press('group', about)} /> : null}
          </div>
          <Area ref={area} left="fold" right="sheet" data-testid="tickets-relations-page" className="atlas-scroll-quiet relative flex-1 overflow-y-auto @max-fold/page:flex-none @max-fold/page:overflow-visible">
            {stage ? <div className={PAGE_STAGE_FILL}>{stage}</div> : (
              <>
                {kind === 'lines' && !isGroup ? <PointedLine value={pointed}><Picture numbered={numbered} weaker={unnumbered} chosen={opened} names={names} onLine={pressLine} onPart={pressPart} onPoint={setPointed} /></PointedLine> : null}
                <div className="px-6 pb-10 pt-5 @wide/page:px-10 @wide/page:pt-5.5">
                  <div className="relative mx-auto w-full @min-[1540px]/page:max-w-[960px]">
                    {opened ? <CloseButton label={t('close')} title={t('close')} data-testid="tickets-relations-close" onClick={close} className="absolute right-0 top-0 z-10 -mt-1" /> : null}
                    {isGroup ? <LeftAgain key={opened.key} group={opened.group} root={root} onOpen={onOpen} onMade={onMade} onSettle={settling} />
                    : told === null ? null
                    : opened?.kind === 'line' ? <OpenedLine key={opened.key} line={opened.line} root={root} map={last?.map ?? null} hasMap={told.map === 'read'} tickets={behind} names={names} onOpen={onOpen} onWritten={outside.askAgain} onMap={isMapRead && numbered.length > 0 && opened.line.from.kind === 'concept' ? onMap : undefined} />
                    : opened?.kind === 'part' ? <OpenedPart key={opened.key} part={opened.part} lines={all} isJudged={kind !== 'too-many-without-scope'} fewestTickets={told.fewestTickets} tickets={behind} names={names} onLine={pressLine} onOpen={onOpen} />
                    : told.standing.kind === 'few' ? <FewTickets tickets={told.standing.tickets} names={names} onOpen={onOpen} />
                    : <AllParts parts={told.parts} numbered={numbered} names={names} text={text} onText={setText} onPart={pressPart} />}
                  </div>
                </div>
              </>
            )}
          </Area>
        </>
      )}
    </div>
  );
}

/** The question behind what is open; a group has its own lines, and a part nobody was meant for has none. */
function askedOf(opened: OpenedRelation | null) {
  if (opened?.kind === 'line') return { key: opened.key, from: opened.line.from, to: opened.line.to };
  if (opened?.kind === 'part' && opened.part.tickets > 0) return { key: opened.key, from: opened.part.place, to: null };
  return null;
}

/** Typed words are left alone: closing the group would take them away. */
function closeOnEscape(event: KeyboardEvent, isOpen: boolean, close: () => void) {
  if (event.key !== 'Escape' || !isOpen || isImeComposing(event)) return;
  if ((event.target as Element).closest('textarea, input')) return;
  event.preventDefault();
  event.stopPropagation();
  close();
}

/** What a voice is told: the sentence of what was opened, and the answer once a reading it was told of ended. */
function useSaid(opened: OpenedRelation | null, { last, progress }: OutsideScope, names: RelationWords): string {
  const t = useTranslations('tickets.relations');
  const linesTitle = useTranslations('topology.outside')('title');
  const [hasWaited, setHasWaited] = useState(false);
  // What is opened is told itself, and the answer is not told after it.
  const waits = opened === null && (progress !== null || hasWaited);
  if (waits !== hasWaited) setHasWaited(waits);
  if (opened?.kind === 'line') return names.saidOfRow({ ...opened.line, number: null });
  if (opened?.kind === 'part') return `${names.nameOf(opened.part.place).text}, ${t('ofPart', { n: opened.part.tickets })}`;
  if (opened || !hasWaited || last === null) return '';
  return answerOf(last.told, linesTitle, t);
}

function answerOf({ standing, basis }: OutsideScopeTold, linesTitle: string, t: ReturnType<typeof useTranslations<'tickets.relations'>>): string {
  switch (standing.kind) {
    case 'lines': return `${linesTitle}, ${t('basis', { n: basis.compared })}`;
    case 'few': return fewSaid(basis.merged, t);
    case 'no-line': return t('none');
    case 'too-many-without-scope': return t('many', { k: basis.withoutScope, n: basis.merged });
    default: return '';
  }
}

/** One thing in the middle, while there is no ticket to compare. */
function StageOf({ outside: { last, progress, unread: why, askAgain }, names, unread, onList }: { outside: OutsideScope; names: RelationWords; unread: (why: TicketsUnread, onAgain: () => void) => ReactNode; onList: () => void }) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  if (last) {
    const toList = <Button variant="outline" onClick={onList}>{t('toList')}</Button>;
    const { basis: { openTickets, lastMergedAt }, standing } = last.told;
    return standing.kind === 'none-merged'
      ? <WaitStage title={t('noneMerged')} detail={openTickets > 0 ? t('open', { n: openTickets }) : undefined} action={toList} />
      : <WaitStage title={t('noneLately')} detail={lastMergedAt ? t('last', { day: names.dayAndYear(lastMergedAt) }) : undefined} action={toList} />;
  }
  if (why) return unread(why, askAgain);
  if (progress === null) return null;
  const { read, of } = progress;
  // The count is not told to a voice each time it moves: `announce` stays one sentence.
  return <WaitStage delayed data-testid="tickets-relations-reading" className="tabular-nums" announce={all('reading')} title={of > 0 && read === of ? t('readingGit') : all('reading')} detail={of > 0 && read < of ? t('line', { k: read, n: of }) : undefined} />;
}
