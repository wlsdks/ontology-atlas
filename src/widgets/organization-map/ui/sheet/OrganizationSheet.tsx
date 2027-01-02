import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { LeavingCopy } from '@/shared/motion/leaving-copy';
import { MOTION } from '@/shared/motion/tokens';

import type { OrganizationMapDocument } from '../../model/organization-map-input';
import { nextUnit, type SheetMove } from '../../model/sheet/sheet-keys';
import type { SheetInk, SheetLight, SheetMark, UnitSigns } from '../../model/sheet/sheet-light';
import { roundedPath, sheetLine } from '../../model/sheet/sheet-lines';
import { LOOSE, type PlacedDivision, type PlacedUnit, type SheetPlaces } from '../../model/sheet/sheet-places';
import { signGap, signSize, signWidth, type FittedSheet, type SheetNames, type SheetStepKey } from '../../model/sheet/sheet-size';
import type { SheetSlide } from '../../model/sheet/sheet-slide';
import { DiffersMark } from '../DiffersMark';
import { DocumentMark, PastDueMark } from './DocumentMark';

const INK: Record<SheetInk, string> = {
  lit: 'stroke-[color:var(--color-text-secondary)]',
  differs: 'stroke-[color:var(--organization-map-differs)]',
  pastDue: 'stroke-[color:var(--organization-map-past-due)]',
};
const NAME_TEXT: Record<SheetStepKey, string> = {
  large: 'text-body-lg',
  normal: 'text-body',
  close: 'text-label',
  narrow: 'text-[length:var(--organization-sheet-name-narrow)]',
};
const TITLE_TEXT: Record<SheetStepKey, string> = { large: 'text-title', normal: 'text-title', close: 'text-body-lg', narrow: 'text-body' };
const HEAD_TEXT: Record<SheetStepKey, string> = { ...TITLE_TEXT, close: 'text-title', narrow: 'text-body-lg' };
const KEY_MOVE: Partial<Record<string, SheetMove>> = { ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right', ArrowLeft: 'left', Home: 'first', End: 'last' };
/** A glyph at a row's end keeps this far from the name, or it is left out. */
const MARK_CLEAR = 4;
const SAME_SPOT_PX = 4;
/** A name a little too long for its column stands closer, by no more than this much of its size a letter, its sign nearer. */
const CLOSER_AT_MOST = 0.035;
const CLOSER_SIGN_GAP = 2;
const PRESSABLE = 'absolute flex items-center whitespace-nowrap text-left outline-hidden transition-[background-color,color,box-shadow,font-weight] duration-[var(--motion-base)] ease-[var(--motion-ease)] hover:duration-[var(--motion-fast)] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[color:var(--organization-map-focus-ring)]';

const HEAD_STATE: Partial<Record<UnitState, string>> = {
  pressed: 'bg-[color:var(--color-raised)]',
  start: 'bg-[color:var(--color-raised)]',
  touched: 'bg-[color:var(--frame-card)]',
  pointed: 'bg-[color:var(--frame-card)]',
  receded: 'text-[color:var(--color-text-quaternary)]',
};

/** A narrow sheet and what opens beside it move as one. */
const SLIDE = 'duration-[var(--motion-slow)] ease-[var(--motion-ease)] motion-reduce:transition-none';
/** What belongs to one state of a unit comes and goes with that state's ground: by its inks, since `opacity` would give each of a hundred signs a layer of its own. */
const AWAY = '[fill-opacity:0] [stroke-opacity:0]';
const COMES_AND_GOES = 'transition-[fill-opacity,stroke-opacity] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none';

/** How one unit stands: at rest, lit by a press, out of it, or under a hovered line of the lists. */
type UnitState = 'rest' | 'pressed' | 'start' | 'touched' | 'pointed' | 'receded';

export interface OrganizationSheetControls {
  /** Focuses a unit on the sheet, or the one that takes the keyboard. */
  focusUnit: (slug: string | null) => void;
}

/** While the other end of a way or a relation is being picked. */
export interface SheetPicking {
  from: string | null;
  /** The unit picked, while it is asked which of its documents is meant. */
  chosen: string | null;
  canPick: (unit: string) => boolean;
  /** The line a relation to the unit under the pointer would take is shown. */
  showsLine: boolean;
}

/**
 * Every unit of a large organization on one sheet: a division a block, a department a line on its own
 * ground, a team a line under it. Nothing is joined at rest; a press lights what it reaches, draws the
 * lines along the gutters, and lets every other name recede in its place.
 */
export function OrganizationSheet({
  fitted,
  places,
  above,
  documents,
  signs,
  names,
  light,
  pointed,
  picking,
  slide,
  label,
  words,
  onPress,
  onWalk,
  controlsRef,
}: {
  fitted: FittedSheet;
  places: SheetPlaces;
  /** The units over every division, the top one first. */
  above: readonly string[];
  documents: ReadonlyMap<string, OrganizationMapDocument>;
  signs: ReadonlyMap<string, UnitSigns>;
  names: SheetNames;
  light: SheetLight | null;
  /** Units a hovered line of the lists names. */
  pointed: ReadonlySet<string>;
  picking: SheetPicking | null;
  slide: SheetSlide | null;
  label: string;
  words: { differs: string; pastDue: string; loose: string };
  /** `null`: the empty ground. */
  onPress: (slug: string | null, via?: 'keyboard') => void;
  /** The arrows took the focus to a unit, which what stands beside a narrow sheet may cover. */
  onWalk: (slug: string) => void;
  controlsRef?: Ref<OrganizationSheetControls>;
}) {
  const { step, linePx, titlePx } = fitted;
  const isNarrow = step.key === 'narrow';
  const rootRef = useRef<HTMLDivElement | null>(null);
  const firstUnit = places.units.keys().next().value ?? null;
  const [focused, setFocused] = useState<string | null>(null);
  const tabStop = focused !== null && places.units.has(focused) ? focused : light?.from && places.units.has(light.from) ? light.from : firstUnit;
  const [hovered, setHovered] = useState<string | null>(null);
  const focusUnit = (slug: string | null) => {
    const unit = rootRef.current?.querySelector<HTMLElement>(`[data-unit="${CSS.escape(slug ?? tabStop ?? '')}"]`);
    unit?.focus({ preventScroll: fitted.contentHeight <= (rootRef.current?.clientHeight ?? 0) });
  };
  useImperativeHandle(controlsRef, () => ({ focusUnit }));

  const stateOf = (slug: string): UnitState => {
    if (picking) return slug === picking.from ? 'start' : slug === picking.chosen ? 'touched' : picking.canPick(slug) ? 'rest' : 'receded';
    if (!light) return pointed.has(slug) ? 'pointed' : 'rest';
    if (slug === light.from && light.isPressed) return 'pressed';
    return light.units.has(slug) ? 'touched' : light.under.has(slug) ? 'rest' : 'receded';
  };
  // Long names can make the sheet taller than its frame: what was chosen elsewhere comes into view.
  const startY = light?.from ? places.units.get(light.from)?.y : undefined;
  useEffect(() => {
    const root = rootRef.current;
    if (!root || startY === undefined || (startY - linePx > root.scrollTop + step.head && startY + linePx < root.scrollTop + root.clientHeight)) return;
    root.scrollTo({ top: startY - root.clientHeight / 2, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [linePx, startY, step.head]);
  const titleOf = (slug: string) => documents.get(slug)?.title ?? slug;
  const hasSigns = !light && !picking;

  /** A division whose first column has left keeps its title over its first column in view. */
  const columnsOn = useMemo(() => {
    const moved = new Map(slide ? places.divisions.map((division) => [division.slug, Math.min(Math.max(0, slide.columns - division.column), division.columns - 1)]) : []);
    return (slug: string) => moved.get(slug) ?? 0;
  }, [places, slide]);

  const lines = useMemo(() => {
    const to = picking && hovered !== null && hovered !== picking.from && picking.canPick(hovered) ? hovered : picking?.chosen ?? null;
    const preview = picking?.showsLine && picking.from !== null && to !== null ? [{ from: picking.from, to, ink: 'lit' as const }] : null;
    const joins = preview ?? (picking ? [] : light?.joins ?? []);
    return joins.flatMap((join) => {
      const turns = sheetLine(places, step, join.from, join.to, join.ink !== 'lit' && joins.length > 1, isNarrow, columnsOn);
      return turns ? [{ ...join, path: roundedPath(turns, isNarrow ? 4 : 6), isPreview: preview !== null }] : [];
    });
  }, [columnsOn, hovered, isNarrow, light, picking, places, step]);

  const linesRef = useRef<SVGGElement | null>(null);
  const drawn = lines.length === 0 ? null : lines.map((line) => `${light?.from} ${line.from} ${line.to} ${line.ink}${line.isPreview}`).join();
  const lastPress = useRef<{ x: number; y: number; columns: number } | null>(null);
  const press = (event: MouseEvent<HTMLElement>) => {
    const unit = (event.target as HTMLElement).closest<HTMLElement>('[data-unit]');
    const columns = slide?.columns ?? 0;
    const last = lastPress.current;
    lastPress.current = null;
    if (event.detail > 0 && !picking) {
      // The sheet slid under a hand that held still: pressing again is about what it pressed.
      if (light && last && last.columns !== columns && Math.hypot(event.clientX - last.x, event.clientY - last.y) <= SAME_SPOT_PX) return onPress(null);
      lastPress.current = { x: event.clientX, y: event.clientY, columns };
    }
    // A press by key has no click count.
    onPress(unit?.dataset.unit ?? null, event.detail === 0 ? 'keyboard' : undefined);
  };
  const walk = (event: KeyboardEvent) => {
    const move = KEY_MOVE[event.key];
    const from = (event.target as HTMLElement).dataset.unit;
    if (!move || !from || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const next = nextUnit(places, from, move);
    if (next === null) return;
    onWalk(next);
    focusUnit(next);
  };

  /** A division's title has its whole block, or up to the first gutter while lines run down the gutters. */
  const titleRoom = (unit: PlacedUnit) => {
    const division = places.divisions.find((each) => each.slug === unit.slug);
    return !division || lines.length > 0 ? unit.width + step.pad + step.gapAcross / 2 - 4 : division.width - 2 * step.pad;
  };

  const shift = (slide?.columns ?? 0) * places.columnStep;
  /** A division that runs out of view ends where its last column in view does, its corners round. */
  const shownGround = (division: PlacedDivision): string => {
    const first = step.margin + shift;
    const cutLeft = slide ? Math.max(0, first - division.left) : 0;
    const cutRight = slide ? Math.max(0, division.left + division.width - (first + slide.seen * places.columnStep - step.gapAcross)) : 0;
    return `inset(0 ${cutRight}px 0 ${cutLeft}px round var(${isNarrow ? '--radius-chip' : '--radius-card'}))`;
  };
  const width = fitted.areaWidth + 2 * step.margin;
  return (
    // The units are the controls; a press beside them lets go of what is pressed, as Escape does.
    <div
      ref={rootRef}
      data-testid="organization-sheet"
      data-step={step.key}
      data-columns={places.columns}
      onClick={press}
      onKeyDown={walk}
      onFocus={(event) => setFocused((event.target as HTMLElement).dataset.unit ?? null)}
      onPointerOver={(event) => setHovered((event.target as HTMLElement).closest<HTMLElement>('[data-unit]')?.dataset.unit ?? null)}
      onPointerLeave={() => setHovered(null)}
      className={`atlas-scroll-quiet absolute inset-y-0 left-0 overflow-x-clip overflow-y-auto transition-[clip-path] ${SLIDE}`}
      style={{ width, clipPath: `inset(0 ${slide ? Math.max(0, width - slide.viewWidth) : 0}px 0 0)` }}
    >
      <div className="sticky top-0 z-[2] flex items-center gap-1.5 bg-[color:var(--color-canvas)]" style={{ height: step.head - step.gapDown, marginBottom: step.gapDown, paddingTop: above.length > 0 ? step.gapDown + 2 : 0, paddingLeft: step.margin + step.pad }}>
        {above.map((slug, at) => (
          <span key={slug} className="flex items-center gap-1.5">
            {at > 0 ? <span aria-hidden className="text-[color:var(--color-text-quaternary)]">›</span> : null}
            <button
              type="button"
              data-unit={slug}
              aria-pressed={light?.from === slug && light.isPressed}
              className={cn(HEAD_TEXT[step.key], 'rounded-chip py-0.5 font-[var(--font-weight-strong)] outline-hidden hover:bg-[color:var(--frame-elevated)] focus-visible:ring-2 focus-visible:ring-[color:var(--organization-map-focus-ring)]', HEAD_STATE[stateOf(slug)])}
              style={{ paddingInline: step.nameInset }}
            >
              {titleOf(slug)}
            </button>
          </span>
        ))}
      </div>
      <div
        role="group"
        aria-label={label}
        className={`relative transition-transform ${SLIDE}`}
        style={{ height: places.height - step.head, transform: `translateX(${-shift}px)` }}
      >
        {/* Places count from the frame's top; the head line above them stays while the sheet scrolls. */}
        <div className="absolute inset-x-0" style={{ top: -step.head }}>
          {places.divisions.map((division) => (
            <div
              key={division.slug}
              aria-hidden
              className={`absolute bg-[color:var(--frame-canvas)] transition-[clip-path] ${SLIDE}`}
              style={{ left: division.left, top: division.top, width: division.width, height: division.height, clipPath: shownGround(division) }}
            />
          ))}
          {places.divisions.filter((division) => division.slug === LOOSE).map((division) => (
            <p
              key={division.slug}
              data-testid="organization-sheet-loose"
              className={cn(TITLE_TEXT[step.key], 'absolute flex items-center whitespace-nowrap font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]')}
              style={{ left: division.left + step.pad + step.nameInset + columnsOn(LOOSE) * places.columnStep, top: division.top + 1, height: titlePx }}
            >
              {words.loose}
            </p>
          ))}
          {[...places.units.values()].map((unit) => {
            const sign = signs.get(unit.slug);
            const state = stateOf(unit.slug);
            const title = titleOf(unit.slug);
            return (
              <UnitPress
                key={unit.slug}
                unit={unit}
                title={title}
                said={[title, sign?.differs ? words.differs : null, sign?.pastDue ? words.pastDue : null].filter(Boolean).join(', ')}
                state={unit.kind === 'division' && state === 'receded' && !picking && light?.ends.some((end) => places.units.get(end)?.division === unit.slug) ? 'rest' : state}
                isDisabled={picking !== null && state === 'receded'}
                isTabStop={unit.slug === tabStop}
                differs={Boolean(sign?.differs)}
                pastDue={Boolean(sign?.pastDue)}
                hasSigns={hasSigns || state === 'pressed'}
                isUnknown={unit.kind !== 'division' && Boolean(sign?.isUnknown)}
                mark={state === 'touched' ? light?.units.get(unit.slug) ?? null : null}
                nameWidth={names.widthOf(unit.slug, 'department', unit.kind === 'division' ? step.titleSize : step.nameSize)}
                fitted={fitted}
                titleRoom={unit.kind === 'division' ? titleRoom(unit) : 0}
                titleShift={columnsOn(unit.slug) * places.columnStep}
                linePx={linePx}
                titlePx={titlePx}
              />
            );
          })}
          <svg aria-hidden width="100%" height={places.height} className="pointer-events-none absolute left-0 top-0 overflow-visible">
            <g ref={linesRef}>{lines.map((line, at) => (
              <path
                key={`${light?.from} ${line.from} ${line.to} ${line.ink}`}
                data-testid="organization-sheet-line"
                data-ink={line.ink}
                d={line.path}
                pathLength={line.isPreview ? undefined : 1}
                strokeDasharray={line.isPreview ? '4 4' : 1}
                style={{ transitionDelay: lineDelay(at, lines.length, light?.isPressed === false && lines.length > 1 && light.joins[0]?.from !== light.joins.at(-1)?.from) }}
                className={cn(
                  'fill-none stroke-[1.5] [stroke-linejoin:round]',
                  line.isPreview
                    ? 'stroke-[color:var(--organization-map-selected-ring)]'
                    : cn(INK[line.ink], '[stroke-dashoffset:0] starting:[stroke-dashoffset:1] [transition:stroke-dashoffset_var(--motion-settle)_var(--motion-ease)] motion-reduce:transition-none'),
                )}
              />
            ))}</g>
            <LeavingCopy of={() => linesRef.current} shows={drawn} way="drawingBack" />
          </svg>
        </div>
      </div>
    </div>
  );
}

/** A way draws one step after the other, all of it within the longest entrance; a press draws its lines together. */
function lineDelay(at: number, count: number, isInTurn: boolean): string | undefined {
  if (!isInTurn) return undefined;
  const each = Math.min(MOTION.settle.duration, MOTION.choreography.duration / count);
  return `${(at * each).toFixed(3)}s`;
}

/** The middle of a name's letters stands half a pixel over the middle of its line. */
const SIGN = 'flex-none -translate-y-[0.5px]';
const signOf = (differs: boolean, size: number) => (differs ? <DiffersMark size={size} /> : <PastDueMark size={size} />);

const GROUND: Record<UnitState, string> = {
  rest: 'hover:text-[color:var(--color-text-primary)]',
  pressed: 'bg-[color:var(--color-raised)] shadow-[inset_0_0_0_1.5px_var(--organization-map-selected-ring)]',
  start: 'bg-[color:var(--color-raised)] shadow-[inset_0_0_0_1.5px_var(--organization-map-selected-ring)]',
  touched: 'bg-[color:var(--frame-card)]',
  pointed: 'bg-[color:var(--frame-card)]',
  receded: 'hover:text-[color:var(--color-text-primary)]',
};

const UnitPress = memo(function UnitPress({
  unit,
  title,
  said,
  state,
  isDisabled,
  isTabStop,
  differs,
  pastDue,
  hasSigns,
  isUnknown,
  mark: askedMark,
  nameWidth,
  fitted,
  titleRoom,
  titleShift,
  linePx,
  titlePx,
}: {
  unit: PlacedUnit;
  title: string;
  /** The name with what its signs say. */
  said: string;
  state: UnitState;
  isDisabled: boolean;
  isTabStop: boolean;
  differs: boolean;
  pastDue: boolean;
  /** Its signs are seen; they keep their room while they are not, so no name moves. */
  hasSigns: boolean;
  isUnknown: boolean;
  mark: SheetMark | null;
  /** In the weight it has while lit, so that a press cuts nothing. */
  nameWidth: number;
  fitted: FittedSheet;
  titleRoom: number;
  titleShift: number;
  linePx: number;
  titlePx: number;
}) {
  const { step } = fitted;
  // A mark that goes fades as what it was.
  const [lastMark, setLastMark] = useState<SheetMark | null>(askedMark);
  if (askedMark !== null && askedMark !== lastMark) setLastMark(askedMark);
  const mark = askedMark ?? lastMark;
  const isDivision = unit.kind === 'division';
  const isNarrow = step.key === 'narrow';
  const isLit = state === 'pressed' || state === 'start' || state === 'touched' || state === 'pointed';
  const height = isDivision ? Math.min(titlePx, step.titleSize + 10) : linePx - 2;
  const inset = step.nameInset + Math.min(unit.depth, 1) * 12;
  const signsWidth = (Number(differs) + Number(pastDue)) * signWidth(step);
  const markSize = isNarrow ? 10 : 14;
  // A team's name has the room up to the next column's ground; on ground of its own a name ends inside it.
  const end = unit.width - inset + (unit.kind === 'department' ? -step.nameInset : step.pad - 1);
  const over = nameWidth - (end - signsWidth);
  const nearer = signsWidth > 0 ? signGap - CLOSER_SIGN_GAP : 0;
  const closer = isDivision ? 0 : Math.max(0, over - nearer) / [...title].length;
  const isCloser = !isDivision && over > 0 && closer <= CLOSER_AT_MOST * step.nameSize;
  // A longer one takes its sign before it, where the lines of a press end: the pressed unit's own lines then say it.
  const isSignFirst = unit.kind === 'team' && !isCloser && differs !== pastDue && over > 0;
  const room = isSignFirst ? end : end - signsWidth + (isCloser ? nearer : 0);
  const isCut = !isDivision && !isCloser && nameWidth > room;
  const runsOver = !isDivision && inset + nameWidth + (isSignFirst ? 0 : signsWidth) + MARK_CLEAR > unit.width;
  const spill = runsOver ? step.pad + 1 : 0;
  const hasMark = mark !== null && (isDivision || inset + nameWidth + MARK_CLEAR + markSize + MARK_CLEAR <= unit.width);
  const ink = isLit
    ? 'text-[color:var(--color-text-primary)]'
    : state === 'receded' || isUnknown
      ? 'text-[color:var(--color-text-quaternary)]'
      : unit.kind === 'team' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]';
  const place: CSSProperties = {
    left: unit.x,
    top: unit.y - height / 2,
    height,
    lineHeight: `${height}px`,
    paddingLeft: inset,
    ...(isDivision ? { maxWidth: titleRoom, paddingRight: hasMark ? markSize + 3 * MARK_CLEAR : inset, transform: `translateX(${titleShift}px)` } : { width: unit.width + spill }),
  };
  return (
    <button
      type="button"
      data-unit={unit.slug}
      data-kind={unit.kind}
      data-state={state}
      aria-label={said}
      aria-pressed={state === 'pressed'}
      aria-disabled={isDisabled || undefined}
      tabIndex={isTabStop ? 0 : -1}
      title={isCut || (isDivision && nameWidth > titleRoom - 2 * inset - signsWidth) ? title : undefined}
      onClick={isDisabled ? (event) => event.stopPropagation() : undefined}
      style={place}
      className={cn(
        PRESSABLE,
        isNarrow ? 'rounded-micro' : 'rounded-chip',
        // Over the names: a title that slides on its own layer would else give each name after it one too.
        isDivision ? cn(TITLE_TEXT[step.key], 'z-[1] font-[var(--font-weight-strong)] motion-safe:transition-[background-color,color,box-shadow,transform] duration-[var(--motion-base),var(--motion-base),var(--motion-base),var(--motion-slow)]') : NAME_TEXT[step.key],
        !isDivision && (unit.kind === 'department' || isLit ? 'font-[var(--font-weight-emphasis)]' : 'font-normal'),
        unit.kind === 'department' && !isLit && 'bg-[color:var(--frame-elevated)] hover:bg-[color:var(--frame-card)]',
        unit.kind !== 'department' && !isLit && 'hover:bg-[color:var(--frame-elevated)]',
        isDisabled && 'pointer-events-none',
        ink,
        GROUND[state],
      )}
    >
      {isSignFirst ? <span className={cn('absolute', SIGN, COMES_AND_GOES, (!hasSigns || state === 'pressed') && AWAY)} style={{ left: inset - signSize(step) - 1 }}>{signOf(differs, signSize(step))}</span> : null}
      <span data-testid="organization-sheet-name" className={cn('min-w-0 truncate', isNarrow && !isDivision && 'pt-px')} style={isDivision ? undefined : { maxWidth: room, letterSpacing: isCloser ? -closer : undefined }}>{title}</span>
      {differs && !isSignFirst ? <span className={cn(SIGN, COMES_AND_GOES, !hasSigns && AWAY)} style={{ marginLeft: isCloser ? CLOSER_SIGN_GAP : signGap }}>{signOf(true, signSize(step))}</span> : null}
      {pastDue && !isSignFirst ? <span className={cn(SIGN, COMES_AND_GOES, !hasSigns && AWAY)} style={{ marginLeft: isCloser ? CLOSER_SIGN_GAP : signGap }}>{signOf(false, signSize(step))}</span> : null}
      {hasMark ? (
        <span className={cn('absolute starting:[fill-opacity:0] starting:[stroke-opacity:0]', COMES_AND_GOES, askedMark === null && AWAY)} style={{ right: MARK_CLEAR + spill }}>
          {mark === 'differs' ? <DiffersMark size={isNarrow ? 9 : 12} /> : mark === 'pastDue' ? <PastDueMark size={isNarrow ? 10 : 13} /> : <DocumentMark type={mark} size={markSize} />}
        </span>
      ) : null}
    </button>
  );
});
