import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { TEXT_SIZE_ROOT_PERCENT, useTextSize } from '@/shared/lib/preferences/text-size';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';
import { LeavingCopy } from '@/shared/motion/leaving-copy';
import { controlClass } from '@/shared/ui';
import { DiffersMark, fitSheet, lightOfListed, OrganizationSheet, PastDueMark, placeSheet, readingOrder, SHEET_PLACE_WIDTH, slideSheet, unitOf, unitSigns, type OrganizationMapControls, type OrganizationMapDocument, type OrganizationMapLink, type OrganizationSheetControls, type SheetLight, type SheetPicking, type UnitSheet } from '@/widgets/organization-map';

import { PLACE_GAP_PX, splitPlace } from '../../model/sheet/place-split';
import { sheetLists } from '../../model/sheet/sheet-lists';
import { useSheetNames } from '../../model/sheet/use-sheet-names';
import { todayStamp, type OrganizationMapRead } from '../../model/use-organization-map-read';
import { SheetLists } from './SheetLists';

/** A mounted element's own size, whole pixels. */
function useSize(): [Ref<HTMLDivElement>, { width: number; height: number } | null] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => setSize((before) => (before?.width === element.clientWidth && before.height === element.clientHeight ? before : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/** Whether the element was seen before this frame: what it holds as it arrives does not unfold in it. */
function useHasStood(): [Ref<HTMLDivElement>, boolean] {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [stood, setStood] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (element) afterPaint(() => setStood(element));
  }, [element]);
  return [setElement, element !== null && stood === element];
}

/** The height the card in the box would take with nothing of it cut, or `null` without one. */
function useCardNeeds(card: ReactNode): [(box: HTMLDivElement | null) => void, HTMLDivElement | null, number | null] {
  // A state, not a ref: on a return the card is there before the place that holds it.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [needs, setNeeds] = useState<number | null>(null);
  const hasCard = Boolean(card);
  useLayoutEffect(() => {
    if (!box || !hasCard) return undefined;
    const contentOf = (part: Element) => (part.matches('[data-place-body]') ? part.firstElementChild! : part) as HTMLElement;
    const measure = () => {
      const shell = box.firstElementChild as HTMLElement | null;
      if (shell) setNeeds(Math.ceil([...shell.children].reduce((sum, part) => sum + contentOf(part).offsetHeight, shell.offsetHeight - shell.clientHeight)));
    };
    const resize = new ResizeObserver(measure);
    const parts = new MutationObserver(() => watch());
    // The card, and each part of it, comes and goes: another document, a question over its body.
    const watch = () => {
      resize.disconnect();
      parts.disconnect();
      parts.observe(box, { childList: true });
      if (box.firstElementChild) parts.observe(box.firstElementChild, { childList: true });
      for (const part of box.firstElementChild?.children ?? []) resize.observe(contentOf(part));
      measure();
    };
    watch();
    return () => {
      resize.disconnect();
      parts.disconnect();
    };
  }, [box, hasCard]);
  return [setBox, box, hasCard ? needs : null];
}

const ARRIVES = 'transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] starting:opacity-0 motion-reduce:transition-none';
/** The card and the lists under it share the place's height, and a change of it moves both alike. */
const PLACE_MOVES = 'transition-none motion-safe:group-data-[moves]/place:transition-[height,margin-bottom,visibility] motion-safe:group-data-[moves]/place:duration-[var(--motion-base)]';

/**
 * A large organization seen at once: the sheet, and at its right one place that holds what needs an eye
 * and, over it, what is pressed. So a press never moves the sheet, except where the window is too narrow
 * to keep the place standing: there it opens beside the sheet, which slides by whole columns.
 */
export function SheetStage({ sheet, documents, links, read, light, card: askedCard, cardKey: askedCardKey, pickLine, marked, picking, openKey, onOpen, onPress, onDescribe, onLetGoOfCard, controlsRef, areListsOpened, onListsOpened }: {
  sheet: UnitSheet;
  documents: ReadonlyMap<string, OrganizationMapDocument>;
  links: readonly OrganizationMapLink[];
  read: OrganizationMapRead;
  /** What the pressed document, or the answered way, lights. */
  light: SheetLight | null;
  /** What is pressed or asked, over the lists. */
  card: ReactNode;
  /** What the card is about: another one dissolves into it, the same one stays. */
  cardKey: string | null;
  /** What is being picked, when no more is asked: a narrow window says it over the sheet, so every unit stays in reach. */
  pickLine: ReactNode;
  /** The document the row under the hand in Find names. */
  marked: string | null;
  picking: SheetPicking | null;
  /** The open row of the lists. */
  openKey: string | null;
  onOpen: (key: string | null) => void;
  onPress: (slug: string | null, via?: 'keyboard') => void;
  onDescribe: (slug: string) => void;
  onLetGoOfCard: () => void;
  controlsRef: Ref<OrganizationMapControls>;
  /** A narrow window's lists were asked for. */
  areListsOpened: boolean;
  onListsOpened: (areOpen: boolean) => void;
}) {
  const t = useTranslations('organization');
  const scale = TEXT_SIZE_ROOT_PERCENT[useTextSize()] / 100;
  const [frameRef, frame] = useSize();
  const [pointedAt, setPointedAt] = useState<readonly string[]>([]);
  const signs = useMemo(() => unitSigns(documents, links), [documents, links]);
  const names = useSheetNames(documents, signs);
  const fitted = useMemo(() => (frame && frame.width > 0 ? fitSheet(sheet, names, frame, scale) : null), [frame, names, scale, sheet]);
  const isPickOver = pickLine !== null && fitted?.listsStand === false;
  const card = isPickOver ? null : askedCard;
  const cardKey = card ? askedCardKey : null;
  const [cardRef, cardBox, cardNeeds] = useCardNeeds(card);
  const [cardPlaceRef, hasStood] = useHasStood();
  const places = useMemo(() => (fitted ? placeSheet(sheet, fitted) : null), [fitted, sheet]);
  const model = useMemo(
    () => sheetLists({ documents, details: read.details, accountsDiffer: read.accountsDiffer, pastDue: read.pastDue, signs, orderOf: places ? readingOrder(places) : () => 0, today: todayStamp() }),
    [documents, places, read, signs],
  );
  const openRow = openKey === null ? null : model.differing.find((row) => row.key === openKey) ?? model.late.find((row) => row.key === openKey) ?? null;
  const rowLight = useMemo(() => {
    if (!openRow) return null;
    const answers = openRow.accounts.flatMap((account) => account.slug ?? []);
    return lightOfListed(openRow.slug, 'daysLate' in openRow ? 'pastDue' : 'differs', answers, documents);
  }, [documents, openRow]);
  const shownLight = light ?? rowLight;
  const pointed = useMemo(() => new Set([...pointedAt, ...(marked === null ? [] : [marked])].flatMap((slug) => unitOf(slug, documents) ?? [])), [documents, marked, pointedAt]);
  const sheetControls = useRef<OrganizationSheetControls | null>(null);
  // The sheet answers what the page asks of either map; it neither zooms nor pans.
  useImperativeHandle(controlsRef, () => ({
    fit: () => undefined,
    zoomIn: () => undefined,
    zoomOut: () => undefined,
    focusDocument: (slug) => sheetControls.current?.focusUnit(slug === null ? null : unitOf(slug, documents)),
    centre: () => ({ x: 0, y: 0 }),
    showUnit: (slug) => sheetControls.current?.focusUnit(slug),
    screenBox: () => null,
  }), [documents]);

  const isPlaceOpen = fitted !== null && (fitted.listsStand || (!isPickOver && (card !== null || openRow !== null || areListsOpened)));
  /** Where the arrows went, until something else is pressed. */
  const [walked, setWalked] = useState<{ under: SheetLight | null; to: string } | null>(null);
  const walkedTo = walked && walked.under === shownLight ? walked.to : null;
  const chosen = picking?.chosen ?? null;
  const slide = useMemo(() => {
    if (!frame || !fitted || !places || fitted.listsStand || !isPlaceOpen) return null;
    const wanted = chosen !== null ? [chosen] : shownLight ? [...shownLight.units].sort(([a, markA], [b, markB]) => Number(b === shownLight.from) - Number(a === shownLight.from) || Number(markB === 'differs') - Number(markA === 'differs')).map(([unit]) => unit) : [];
    return slideSheet(places, fitted, frame.width, scale, walkedTo === null ? wanted : [walkedTo, ...wanted]);
  }, [fitted, frame, isPlaceOpen, places, chosen, scale, shownLight, walkedTo]);

  const headings = Math.max(1, Number(model.differing.length > 0) + Number(model.late.length > 0) + Number(model.unknown.count > 0));
  const margin = fitted?.step.margin ?? 0;
  const placeTop = fitted?.listsStand === false ? fitted.step.head : margin;
  const placeHeight = (frame?.height ?? 0) - placeTop - margin;
  const split = splitPlace(placeHeight, cardNeeds, headings, scale);
  const listPress = (sign: ReactNode, title: string, count: number, testId: string) => (
    <button type="button" data-testid={testId} onClick={() => onListsOpened(true)} className={controlClass({ shape: 'chip', size: 'sm', hoverSurface: 'lift', className: 'gap-1.5 border-transparent bg-[color:var(--frame-elevated)] text-body text-[color:var(--color-text-primary)]' })}>
      {sign}{title}<span className="tabular-nums text-[color:var(--color-text-secondary)]">{count}</span>
    </button>
  );
  // The page lets go of what stands over the lists; then the open row goes, then the lists a narrow window opened.
  useScreenEscape(!askedCard && (openRow !== null || areListsOpened), () => {
    if (openRow) return onOpen(null);
    sheetControls.current?.focusUnit(null);
    return onListsOpened(false);
  });
  // A row that left with the place under the hand says nothing more of it.
  if (!isPlaceOpen && pointedAt.length > 0) setPointedAt([]);
  const placeRef = useRef<HTMLDivElement | null>(null);
  const overRef = useRef<HTMLDivElement | null>(null);
  const over = fitted === null ? null : isPickOver ? 'pick' : isPlaceOpen ? null : 'lists';
  return (
    <div ref={frameRef} data-testid="organization-sheet-stage" data-place={fitted?.listsStand ? 'standing' : isPlaceOpen ? 'open' : 'closed'} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {fitted && places && frame ? (
        <>
          <OrganizationSheet
            fitted={fitted}
            places={places}
            above={sheet.above}
            documents={documents}
            signs={signs}
            names={names}
            light={shownLight}
            pointed={pointed}
            picking={picking}
            slide={slide}
            label={t('map.sheet.sheetLabel', { title: documents.get(sheet.above[0] ?? '')?.title ?? t('types.unit') })}
            words={{ differs: t('map.sheet.unitDiffers'), pastDue: t('map.sheet.unitLate'), loose: t('map.sheet.loose') }}
            onPress={onPress}
            onWalk={(to) => setWalked({ under: shownLight, to })}
            controlsRef={sheetControls}
          />
          <LeavingCopy of={() => overRef.current} shows={over} />
          <LeavingCopy of={() => placeRef.current} shows={isPlaceOpen ? 'open' : null} way="toTheRight" />
          {isPickOver ? (
            <div key="pick" ref={overRef} className={`${ARRIVES} absolute right-0 top-0 z-[3] flex items-center bg-[color:var(--color-canvas)] pl-4`} style={{ height: fitted.step.head - fitted.step.gapDown, paddingTop: fitted.step.gapDown + 2, paddingRight: margin, maxWidth: '75%' }}>{pickLine}</div>
          ) : !isPlaceOpen ? (
            <div key="lists" ref={overRef} className={`${ARRIVES} absolute right-0 top-0 z-[3] flex items-center gap-1.5`} style={{ height: fitted.step.head - fitted.step.gapDown, paddingTop: fitted.step.gapDown + 2, paddingRight: margin }}>
              {model.differing.length > 0 ? listPress(<DiffersMark size={14} />, t(model.areAllDecisions ? 'map.sheet.differingDecisions' : 'map.sheet.differing'), model.differing.length, 'organization-sheet-open-differing') : null}
              {model.late.length > 0 ? listPress(<PastDueMark size={14} />, t('pastDue'), model.late.length, 'organization-sheet-open-late') : null}
              {model.unknown.count > 0 ? listPress(null, t('map.sheet.unknownWork'), model.unknown.count, 'organization-sheet-open-unknown') : null}
            </div>
          ) : (
            <div
              key="place"
              ref={placeRef}
              data-testid="organization-sheet-place"
              data-moves={hasStood || undefined}
              className={`group/place absolute flex flex-col ${fitted.listsStand ? '' : 'transition-[translate] duration-[var(--motion-slow)] ease-[var(--motion-ease)] starting:translate-x-[calc(100%+1rem)] motion-reduce:transition-none'}`}
              style={{ right: margin, top: placeTop, height: placeHeight, width: slide ? slide.placeWidth : SHEET_PLACE_WIDTH * scale }}
            >
              <div ref={cardPlaceRef} data-testid="organization-sheet-card" style={{ height: split.card, marginBottom: card === null ? 0 : PLACE_GAP_PX }} className={`relative flex-none overflow-hidden rounded-card ${PLACE_MOVES}`}>
                <div key={card === null ? 'none' : 'card'} ref={cardRef} className={`h-full ${ARRIVES}`}>{card}</div>
                <LeavingCopy of={() => cardBox} shows={cardKey} />
              </div>
              <SheetLists
                model={model}
                height={split.lists}
                moves={PLACE_MOVES}
                scale={scale}
                isCollapsed={split.areListsCollapsed}
                openKey={openRow?.key ?? null}
                onOpen={onOpen}
                onPoint={setPointedAt}
                onDescribe={onDescribe}
                onPressUnit={onPress}
                onShow={onLetGoOfCard}
                onClose={fitted.listsStand || card !== null ? undefined : () => {
                  onListsOpened(false);
                  onOpen(null);
                }}
              />
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
