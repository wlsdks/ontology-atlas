import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { FOLDED_AWAY_WIDE } from '@/shared/lib/navigation/use-folded-list';
import { hasKeptScroll, useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { RowList } from '@/shared/ui/controls/row-list';
import { Area } from '@/shared/ui/surfaces/area';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useMarked } from '../model/kept-reading';
import { wrapOf } from './use-wiki-words';

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/** Its words stand on the edge of the part's name, and its ground reaches out past them on both sides. */
const ROW = cn('ml-11 flex w-[calc(100%-2.75rem)] items-baseline justify-between gap-3 rounded-card px-3 py-2 text-left text-body leading-body transition-colors duration-[var(--motion-fast)]', FOCUS);
const HEADING = 'font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const COUNT = 'flex-none font-normal tabular-nums text-[color:var(--color-text-tertiary)]';
const TWO_AREAS_PART = 'w-[clamp(20rem,40cqw,26rem)] flex-none @max-fold/page:w-auto @max-fold/page:flex-1';
/** What a page with room for one area leaves out. */
const NOT_BOTH = '@max-fold/page:hidden';

export interface Title {
  /** Names its section too. */
  id: string;
  name: string;
}

export interface TitleGroup {
  key: string;
  heading: string;
  titles: readonly Title[];
  count?: string;
  /** Its heading is the press for the one section it has. */
  isOneSection?: boolean;
  /** Folds away; its sections stand beside only while it is open. */
  fold?: { isOpen: boolean; onTurn: () => void; more: { label: string; onPress: () => void } | null };
}

interface ReadingPanesProps {
  /** What is read: names the titles and what stands beside them. */
  name: string;
  scrollKey: string;
  /** The parts list stands in the place of both on a page too narrow for it. */
  isAway: boolean;
  head: ReactNode;
  groups: readonly TitleGroup[];
  renderSection: (id: string, headingRef: (element: HTMLElement | null) => void) => ReactNode;
  /** Over the first section, and under the last. */
  note?: ReactNode;
  foot?: ReactNode;
  /** The section this was opened for. */
  wanted?: string;
}

const NOTHING_SHOWN: readonly Title[] = [];
const shownOf = ({ fold, titles }: TitleGroup) => (fold && !fold.isOpen ? NOTHING_SHOWN : titles);

/**
 * Titles that stay, and beside them everything they name, read on from one to the next. A press on a title
 * brings its section to the top; scrolling moves the mark among the titles.
 */
export function ReadingPanes({ name, scrollKey, isAway, head, groups, renderSection, note, foot, wanted }: ReadingPanesProps) {
  const focus = useFocusIntent();
  const isOneArea = usePageFolds();
  const [marked, setMarked] = useMarked(scrollKey, wanted);
  const [isReading, setReading] = useState(() => wanted !== undefined || hasKeptScroll(scrollKey));
  const titlesBox = useRef<HTMLDivElement>(null);
  const sectionsBox = useRef<HTMLDivElement>(null);
  const keptTitles = useKeptScroll(`${scrollKey}:titles`, titlesBox);
  const keptSections = useKeptScroll(scrollKey, sectionsBox);
  const ids = groups.flatMap((group) => shownOf(group).map(({ id }) => id));
  const current = marked !== undefined && ids.includes(marked) ? marked : ids[0];
  // Only the person's own scrolling moves the mark: the last sections never reach the top, and a place given back is no scrolling.
  const isByHand = useRef(false);
  const hasLanded = useRef(false);
  const isRead = ids.length > 0;
  // What comes after a wait brightens where it stands, the titles before what they name.
  const [hasWaited] = useState(!isRead);

  const sectionOf = useCallback((id: string) => sectionsBox.current?.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`), []);
  useLayoutEffect(() => {
    if (!isRead || hasLanded.current) return;
    hasLanded.current = true;
    if (wanted === undefined || hasKeptScroll(scrollKey)) return;
    sectionOf(wanted)?.scrollIntoView?.({ block: 'start' });
  }, [isRead, wanted, scrollKey, sectionOf]);
  useLayoutEffect(() => {
    const box = titlesBox.current;
    if (!box || current === undefined || box.matches(':hover') || box.contains(document.activeElement)) return;
    box.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const read = (id: string, goesThere: boolean) => {
    isByHand.current = false;
    setMarked(id);
    setReading(true);
    focus.scroll(() => sectionOf(id), { block: 'start' });
    if (goesThere || isOneArea) focus.focus(`heading ${id}`, { preventScroll: true });
  };
  const markByScroll = () => {
    const box = sectionsBox.current;
    if (!box || !isByHand.current) return;
    const furthest = box.scrollHeight - box.clientHeight;
    if (furthest <= 0) return;
    // The line that is read goes from the top at the start to the foot at the end, so a short last section has its turn.
    const line = box.getBoundingClientRect().top + (box.scrollTop / furthest) * box.clientHeight + 1;
    let at: string | undefined;
    for (const section of box.querySelectorAll<HTMLElement>('[data-section]')) {
      if (section.getBoundingClientRect().top > line) break;
      at = section.dataset.section;
    }
    setMarked(at ?? ids[0]);
  };
  const takeByHand = () => {
    isByHand.current = true;
  };
  const backToTitles = () => {
    setReading(false);
    if (current !== undefined) focus.focus(`title ${current}`);
  };
  const onSectionsKey = (event: KeyboardEvent) => {
    takeByHand();
    if (event.key !== 'Escape' || current === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    backToTitles();
  };

  const titleRow = ({ id, name: words }: Title, look: string, count?: string) => (
    <button
      ref={focus.target(`title ${id}`)}
      type="button"
      data-row
      data-testid="wiki-title"
      data-id={id}
      tabIndex={id === current ? 0 : -1}
      aria-current={id === current || undefined}
      // A key presses without a pointer: the person reads on with the keys.
      onClick={(event) => read(id, event.detail === 0)}
      className={cn(ROW, look, id === current ? 'bg-[color:var(--color-raised)] text-[color:var(--color-text-primary)]' : 'hover:bg-[color:var(--color-overlay-1)]')}
    >
      <span className={cn('min-w-0', wrapOf(words))}>{words}</span>
      {count ? <span className={COUNT}>{count}</span> : null}
    </button>
  );
  const group = (one: TitleGroup, at: number) => {
    const gap = at === 0 ? 'mt-6' : 'mt-7';
    const [only] = one.titles;
    if (one.isOneSection && only) return <li key={one.key} className={gap}>{titleRow(only, HEADING, one.count)}</li>;
    if (one.fold) return <FoldedGroup key={one.key} group={one} fold={one.fold} className={gap} row={(title) => titleRow(title, 'text-[color:var(--color-text-tertiary)]')} />;
    return [
      <li key={one.key} role="presentation" className={cn('ml-14 flex h-7 items-center text-body leading-body', gap, HEADING)}><h2>{one.heading}</h2></li>,
      ...one.titles.map((title) => <li key={title.id}>{titleRow(title, 'text-[color:var(--color-text-secondary)]')}</li>),
    ];
  };

  return (
    <>
      <Area left="foldWide" right="fold" ref={keptTitles} data-testid="wiki-titles" className={cn('atlas-scroll-quiet overflow-y-auto pb-5 pr-3 pt-5', TWO_AREAS_PART, isAway && FOLDED_AWAY_WIDE, isReading && NOT_BOTH)}>
        <div className="pl-14 pr-2">{head}</div>
        {isRead ? (
          <nav aria-label={name} className={cn(hasWaited && 'motion-swap-in')}>
            <RowList label={name} onWalk={(row) => row.dataset.id !== undefined && !isOneArea && read(row.dataset.id, false)}>{groups.map(group)}</RowList>
          </nav>
        ) : null}
      </Area>
      <Area
        left="sheet"
        right="sheet"
        ref={keptSections}
        role="region"
        aria-label={name}
        tabIndex={0}
        data-testid="wiki-page"
        onScroll={markByScroll}
        onWheel={takeByHand}
        onTouchMove={takeByHand}
        onPointerDown={takeByHand}
        onKeyDown={onSectionsKey}
        className={cn('atlas-scroll-quiet flex-1 overflow-y-auto', FOCUS, isAway && FOLDED_AWAY_WIDE, !isReading && NOT_BOTH)}
      >
        <button type="button" data-testid="wiki-back-to-titles" onClick={backToTitles} className={cn('sticky top-0 z-10 flex h-11 w-full flex-none items-center gap-1.5 bg-[color:var(--color-elevated)] px-4 text-body leading-body text-[color:var(--color-text-secondary)] @fold/page:hidden', FOCUS)}>
          <ChevronLeft aria-hidden size={ICON_SIZE.md} className="flex-none" />
          <span className="min-w-0 truncate">{name}</span>
        </button>
        <div className="mx-auto w-full max-w-180 px-10 pb-10 pt-5 @max-fold/page:px-6 @max-fold/page:pt-2">
          {note}
          {isRead ? (
            <div className={cn(hasWaited && 'motion-swap-in [animation-delay:var(--motion-fast)]')}>
              {groups.flatMap((one, at) => shownOf(one).map(({ id }, place) => (
                <section
                  key={id}
                  data-section={id}
                  className={at + place === 0 ? 'scroll-mt-5 @max-fold/page:scroll-mt-13' : 'mt-8 -scroll-mt-1 border-t border-[color:var(--color-divider)] pt-6 @max-fold/page:scroll-mt-10'}
                >
                  {at > 0 && place === 0 ? <p className={cn('pb-3 text-body leading-body', HEADING)}>{one.heading}</p> : null}
                  {renderSection(id, focus.target(`heading ${id}`))}
                </section>
              )))}
            </div>
          ) : null}
          {foot}
        </div>
      </Area>
    </>
  );
}

function FoldedGroup({ group, fold, row, className }: { group: TitleGroup; fold: NonNullable<TitleGroup['fold']>; row: (title: Title) => ReactNode; className: string }) {
  const id = `wiki-fold-${group.key}`;
  return (
    <li className={className}>
      <button type="button" data-row data-testid="wiki-rest" aria-expanded={fold.isOpen} aria-controls={id} onClick={fold.onTurn} className={cn(ROW, 'relative hover:bg-[color:var(--color-overlay-1)]', HEADING)}>
        <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('absolute -left-2 top-3 text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', fold.isOpen && 'rotate-90')} />
        <span className="min-w-0">{group.heading}</span>
        <span className={COUNT}>{group.count}</span>
      </button>
      <RowDisclosure open={fold.isOpen} id={id}>
        <ul>
          {group.titles.map((title) => <li key={title.id}>{row(title)}</li>)}
          {fold.more ? (
            <li><button type="button" data-row data-testid="wiki-rest-more" onClick={fold.more.onPress} className={cn(ROW, 'text-[color:var(--color-indigo-accent)] hover:bg-[color:var(--color-overlay-1)]')}>{fold.more.label}</button></li>
          ) : null}
        </ul>
      </RowDisclosure>
    </li>
  );
}

/** A page that has one thing to say: the head, and a sentence under it. */
export function OnePane({ isAway, head, children }: { isAway: boolean; head: ReactNode; children: ReactNode }) {
  return (
    <Area left="foldWide" right="sheet" data-testid="wiki-page" className={cn('atlas-scroll-quiet flex-1 overflow-y-auto', isAway && FOLDED_AWAY_WIDE)}>
      <div className="mx-auto w-full max-w-184 pb-10 pl-14 pr-10 pt-5">
        {head}
        <div className="mt-5">{children}</div>
      </div>
    </Area>
  );
}
