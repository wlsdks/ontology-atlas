import { notFound } from '@tanstack/react-router';
import { PanelLeftOpen, PenLine, Plus } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState, useVaultSessionIdentityScope, type FileLook } from '@/entities/vault-session';
import { useActiveTurn } from '@/features/work-run';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useIsLaidOutFreely, writeIsLaidOutFreely } from '@/shared/lib/preferences/organization-map-layout-preference';
import { CHROME_GROUP_ON_BAR, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { relationLabel as labelOfRelation, type RelationWords } from '@/shared/lib/organization/relation-label';
import { holderUnread, unreadFiles } from '@/shared/lib/organization/unread-files';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import type { Basis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { nameOrder } from '@/shared/lib/locale-text/text-order';
import { ChromeTile, Tooltip, Button, controlClass, useToast, WaitStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { OrganizationMap, TypeGlyphSvg, wayCardSide, type CaptionWords, type MapPicking, type MapPosition, type MapWays, type OrganizationMapControls, type OrganizationMapDocument, type OrganizationMapDocumentType, type WayCardSide } from '@/widgets/organization-map';

import { useOrganizationAgent } from '@/widgets/agent-talk-panel';
import { StartStage, takeHandRequest, UnreadFilesNote } from '@/widgets/organization-claim';

import { clearPlace } from '../model/clear-place';
import { withoutUnreadHolders } from '../model/unread-holders';
import { connectionsOf, documentsNaming } from '../model/document-panel';
import type { HandRefusal } from '../model/hand-refusal';
import { ofOpenFolder } from '../model/of-open-folder';
import { joinableSlugs, readRelationTable, relationOptions, rememberTypeMade, typeToMake, type RelationOption, type RelationTable } from '../model/relation-options';
import { useHandWrites } from '../model/use-hand-writes';
import { heldPositionsOf, holdPositions, todayStamp, useOrganizationMapRead } from '../model/use-organization-map-read';
import { useMapWay } from '../model/use-map-way';
import { wayCardOf } from '../model/way-card';
import { AddNodePopover } from './AddNodePopover';
import { DocumentPanel } from './DocumentPanel';
import { MapFind } from './MapFind';
import { WayCard } from './WayCard';
import { SheetView, type PanelInPlace } from './sheet/SheetView';
import { RelationDialog, type RelationSubmission } from './RelationDialog';
import { MapZoomControls } from './MapZoomControls';
import { useMapRoom } from '../model/use-map-room';
import { MapKey, KEY_INSET_PX } from './MapKey';
import { LIST_PANEL_INSET_PX, LIST_PANEL_WIDTH_PX, MapListPanel } from './MapListPanel';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { closeKeepingUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { useKeptWhileEdited } from '@/shared/lib/navigation/use-kept-while-edited';
import { useSaysGone } from '@/shared/ui/fields/gone-file';
import { PageHeaderBar } from '@/shared/ui/layout/page-header-bar';
import { LastHandWriteLine } from '@/shared/ui/status/last-hand-write-line';

type MapState = 'loading' | 'failed' | 'empty' | 'ready';

/** The gap (1rem) between the map's edge, or the panel, and the zoom tiles. */
const EDGE_INSET_PX = 16;
/** The way card's offset from the stage's edge it docks to (1rem), which the camera keeps clear with the card. */
const CARD_EDGE_PX = 16;
/** What the floating list covers at the stage's left: its width and its inset. */
/** A note on the stage: the folder's unread files, the last removal, and the question of which document. */
const NOTE_CARD = 'pointer-events-auto rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] pl-3';
const LIST_COVER_PX = LIST_PANEL_INSET_PX + LIST_PANEL_WIDTH_PX;
/** The tile that opens the folded list again. */
const LIST_TILE_PX = 36;
/** The zoom tiles' column at the stage's right (a tile and its inset), which a card docked at the bottom stops short of. */
const ZOOM_COLUMN_PX = 36 + 16;

/** The node form: the folder it opened in, where (pixels in the stage, `null` from the header), the world point the node takes, and where the focus returns. */
interface Adding {
  rootPath: string | null;
  at: { x: number; y: number } | null;
  world: { x: number; y: number };
  /** The kind another screen asked for; the form otherwise opens on the kind made last. */
  kind?: OrganizationMapDocumentType;
  returnFocus: HTMLElement | null;
}

/** The relation form: the folder it opened in, the document the drawing started from, the one picked, and what the two types allow. */
interface Joining {
  rootPath: string | null;
  from: OrganizationMapDocument;
  to: OrganizationMapDocument;
  options: RelationOption[];
}

const heightOf = (element: HTMLElement) => element.getBoundingClientRect().height;
/** Where `element` ends, from the top of the stage it is placed in. */
const bottomOf = (element: HTMLElement) => element.offsetTop + element.offsetHeight;

/** `read` of the element while it stands, and again whenever its size changes; 0 without one. */
function useMeasured(element: HTMLElement | null, read: (element: HTMLElement) => number): number {
  const [value, setValue] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => setValue(read(element));
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [element, read]);
  return element ? value : 0;
}

/**
 * `/organization-map`: an organization folder's documents as a graph to touch. The canvas fills the
 * pane; a press opens the compact panel at its right inset; Escape lets go. Another folder's
 * address answers as an unknown one does.
 */
export function OrganizationMapPage() {
  const t = useTranslations('organization');
  const tRail = useTranslations('navRail');
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useOrganizationMapRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  // The chosen document waits for the person's return, as the code map's concept does.
  const [chosen, setChosen] = useArrivalMemory<string | null>(rootPath && `${rootPath}:organization-map-document`, null);
  // Chosen by keyboard, so the panel's title takes the focus; never on a return.
  const [focusPanelOf, setFocusPanelOf] = useState<string | null>(null);
  const unreadHolders = useMemo(() => holderUnread(read.value?.problems ?? []), [read.value]);
  const documents = useMemo(() => read.value && withoutUnreadHolders(read.value.map.documents, unreadHolders), [read.value, unreadHolders]);
  const state: MapState = read.failed ? 'failed' : !read.value ? 'loading' : read.value.map.documents.length === 0 ? 'empty' : 'ready';
  const select = useCallback(
    (slug: string | null, via?: 'keyboard') => closeKeepingUnsavedText(() => {
      setChosen(slug);
      setFocusPanelOf(via === 'keyboard' ? slug : null);
    }),
    [setChosen],
  );
  const walkTo = useCallback((slug: string) => select(slug, 'keyboard'), [select]);
  const onMoved = useCallback((positions: MapPosition[]) => {
    if (rootPath) holdPositions(rootPath, positions);
  }, [rootPath]);
  const relationWords = t.raw('relations') as RelationWords;
  const relationLabel = useCallback((says: string) => labelOfRelation(says, relationWords), [relationWords]);
  /** The same relation read from its other end. */
  const arrivingLabel = useCallback((says: string) => (t.has(`map.sheet.incoming.${says}`) ? t(`map.sheet.incoming.${says}`) : relationLabel(says)), [relationLabel, t]);
  const typeLabel = useCallback((type: OrganizationMapDocumentType) => t(`types.${type}`), [t]);
  const mapDocuments = useMemo(() => new Map((documents ?? []).map((document) => [document.slug, document])), [documents]);
  // A document that a re-read removed or renamed is not chosen.
  const selectedSlug = chosen !== null && mapDocuments.has(chosen) ? chosen : null;
  const selectedDocument = selectedSlug ? mapDocuments.get(selectedSlug) ?? null : null;
  const detail = selectedSlug && read.value ? read.value.details.get(selectedSlug) ?? null : null;
  const [holdsInPlace, setHoldsInPlace] = useState(false);
  const opened = useMemo(() => selectedDocument && { document: selectedDocument, detail }, [detail, selectedDocument]);
  const panel = useKeptWhileEdited(opened, chosen, holdsInPlace);
  const shownDocument = panel.shown?.document ?? null;
  const panelIsGone = useSaysGone(panel.isGone);
  const connections = useMemo(
    () => (selectedSlug && read.value ? connectionsOf(selectedSlug, read.value.map.links, mapDocuments) : []),
    [mapDocuments, read.value, selectedSlug],
  );
  const isLaidOutFreely = useIsLaidOutFreely(rootPath);
  const unitSheet = read.value?.map.sheet ?? null;
  /** The large organization's one sheet stands instead of the free map. */
  const shownSheet = state === 'ready' && !isLaidOutFreely ? unitSheet : null;
  const [areListsOpened, setAreListsOpened] = useState(false);
  const [markedInFind, setMarkedInFind] = useState<string | null>(null);
  const controls = useRef<OrganizationMapControls | null>(null);
  const intent = useFocusIntent();
  const [mapLit, setMapLit] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  // Closing while the focus is in the panel hands it back to the document's button in the map's
  // list (or the canvas), before the panel and its focused control leave.
  const closePanel = useCallback(() => {
    if (selectedSlug && panelRef.current?.contains(window.document.activeElement)) controls.current?.focusDocument(selectedSlug);
    select(null);
  }, [select, selectedSlug]);

  const turnRunning = useActiveTurn(useVaultSessionIdentityScope()) !== null;
  const { addDocument, addRelation, askRuleOut, describe, lookAt, letGoOfLast, remove, ruleOut, undo: undoHandWrite, last: lastHandWrite } = useHandWrites({ rootPath, reread: read.reread });
  const canWrite = rootPath !== null;
  const canChange = canWrite && !panelIsGone;
  const namedBy = useMemo(() => (selectedSlug && read.value ? documentsNaming(selectedSlug, read.value.details, vault.manifest) : []), [read.value, selectedSlug, vault.manifest]);
  const removeDocument = async (document: OrganizationMapDocument, seen: Promise<FileLook>) => {
    await remove(document.slug, document.title, seen);
    controls.current?.focusDocument(null);
    select(null);
  };
  const [table, setTable] = useState<RelationTable | null>(null);
  useEffect(() => {
    if (!canWrite) return;
    let live = true;
    void readRelationTable().then((answer) => {
      if (live) setTable(answer);
    });
    return () => {
      live = false;
    };
  }, [canWrite]);
  const documentOf = useCallback((slug: string) => mapDocuments.get(slug) ?? null, [mapDocuments]);
  const locale = useLocale();
  const roles = useMemo(() => (documents ?? []).filter((document) => document.type === 'role').sort((a, b) => nameOrder(locale)(a.title, b.title)), [documents, locale]);

  const [heldJoining, setJoining] = useState<Joining | null>(null);
  const joining = ofOpenFolder(heldJoining, rootPath);
  if (heldJoining && !joining) setJoining(null);

  const [heldAdding, setAdding] = useState<Adding | null>(null);
  // A form belongs to the folder it opened in: another folder opening lets it go.
  const adding = ofOpenFolder(heldAdding, rootPath);
  if (heldAdding && !adding) setAdding(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const openAdd = useCallback((at: Adding['at'], world: Adding['world'], kind?: Adding['kind']) => {
    const focused = window.document.activeElement;
    // Arriving from another screen nothing here has the focus: closing the form leaves it on the map.
    setAdding({ rootPath, at, world, kind, returnFocus: focused instanceof HTMLElement && focused !== window.document.body ? focused : mainRef.current });
  }, [rootPath]);
  const returnFocus = adding?.returnFocus ?? null;
  const closeAdd = useCallback(() => {
    setAdding(null);
    if (returnFocus?.isConnected) intent.focus(() => returnFocus, { preventScroll: true });
  }, [intent, returnFocus]);
  /** Where a document made without a pressed place goes: the middle of what is shown, clear of what stands there. */
  const newPlace = () => {
    const places = new Map((documents ?? []).map((document) => [document.slug, { x: document.x, y: document.y }]));
    for (const { slug, x, y } of rootPath ? heldPositionsOf(rootPath) : []) if (places.has(slug)) places.set(slug, { x, y });
    return clearPlace(controls.current?.centre() ?? { x: 0, y: 0 }, [...places.values()]);
  };
  const addFromHeader = () => openAdd(null, newPlace(), state === 'empty' ? FIRST_KIND : undefined);
  // "Add by hand" on another screen lands here with the form open on the kind that screen lacks.
  const askedPlace = useEffectEvent(newPlace);
  const formReady = state === 'empty' || state === 'ready';
  useEffect(() => {
    if (!rootPath || !formReady) return;
    const kind = takeHandRequest(rootPath);
    if (kind) openAdd(null, askedPlace(), kind);
  }, [formReady, openAdd, rootPath]);
  const submitNode = async (type: OrganizationMapDocumentType, title: string): Promise<HandRefusal | null> => {
    if (!adding) return null;
    const answer = await addDocument(type, title, adding.world);
    if (!('slug' in answer)) return answer;
    rememberTypeMade(type);
    setAdding(null);
    select(answer.slug, 'keyboard');
    return null;
  };

  // The pick-a-target state runs from the selected document; it ends with the selection.
  const [pickingFrom, setPickingFrom] = useState<string | null>(null);
  const [cannotJoin, setCannotJoin] = useState<string | null>(null);
  // Letting go of the selection, or choosing another document, ends the state for good.
  if (pickingFrom !== null && pickingFrom !== selectedSlug) setPickingFrom(null);
  const picking = pickingFrom !== null && pickingFrom === selectedSlug ? pickingFrom : null;
  const pickingDocument = picking ? mapDocuments.get(picking) ?? null : null;
  const joinable = useMemo(
    () => (pickingDocument && table ? joinableSlugs(pickingDocument, documents ?? [], table) : null),
    [documents, pickingDocument, table],
  );
  const leavePicking = useCallback(() => {
    setPickingFrom(null);
    setCannotJoin(null);
  }, []);

  // The way: picking its other end from a document, then the answer, lit on the map and in the card.
  const toast = useToast();
  const wayFailed = useCallback(() => {
    toast.show(t('map.way.failed'), 'error');
  }, [t, toast]);
  const way = useMapWay(rootPath, shownSheet !== null, wayFailed);
  const findRef = useRef<HTMLInputElement | null>(null);
  const wayPickingDocument = way.pickingFrom ? mapDocuments.get(way.pickingFrom) ?? null : null;
  const mapPicking = useMemo<MapPicking | null>(
    () => (picking ? { from: picking, joinable } : way.pickingFrom ? { from: way.pickingFrom, joinable: null, purpose: 'way' } : null),
    [joinable, picking, way.pickingFrom],
  );
  const wayAnswer = way.answer && mapDocuments.has(way.answer.from) && mapDocuments.has(way.answer.to) ? way.answer : null;
  const wayCard = useMemo(() => (wayAnswer ? wayCardOf(wayAnswer.answer) : null), [wayAnswer]);
  const mapWays = useMemo<MapWays | null>(
    () => (wayAnswer ? { ends: [wayAnswer.from, wayAnswer.to], ways: wayAnswer.answer.ways.map((each) => each.hops), nearest: wayAnswer.answer.none?.nearest ?? [] } : null),
    [wayAnswer],
  );
  const wayHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [cardElement, setCardElement] = useState<HTMLElement | null>(null);
  const cardHeight = useMeasured(cardElement, heightOf);
  const [notesElement, setNotesElement] = useState<HTMLElement | null>(null);
  const notesBottom = useMeasured(notesElement, bottomOf);
  // The card docks along the top or the bottom of the free stage, whichever leaves the way more
  // room, decided once per answer before the card is painted; the camera then keeps the way clear.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [docked, setDocked] = useState<{ answer: unknown; side: WayCardSide } | null>(null);
  const cardSide: WayCardSide = docked && docked.answer === wayAnswer ? docked.side : 'top';
  // The other end of a way or a relation is typed in Find, so the list stands while one is picked.
  const { rightCover, tight, listShown, reopenList } = useMapRoom(shownDocument?.slug ?? null, mapPicking !== null);
  const listCover = listShown ? LIST_COVER_PX : 0;
  /** Where the free map's top line starts: past the list, or past the tile that opens it. */
  const topLineLeft = (listShown ? LIST_COVER_PX : LIST_PANEL_INSET_PX + LIST_TILE_PX) + CARD_EDGE_PX;
  const cannotJoinDocument = cannotJoin ? mapDocuments.get(cannotJoin) ?? null : null;
  const pickLine = wayPickingDocument
    ? { testId: 'organization-map-way-pick-line', words: t('map.way.pickLine', { title: wayPickingDocument.title }), onCancel: way.leavePicking }
    : pickingDocument
      ? {
        testId: 'organization-map-pick-line',
        words: cannotJoinDocument
          ? t('map.hand.pickNone', { from: pickingDocument.title, to: cannotJoinDocument.title })
          : t('map.hand.pickLine', { title: pickingDocument.title }),
        onCancel: leavePicking,
      }
      : null;
  const openFind = () => {
    reopenList();
    intent.focus(findRef, { preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!wayAnswer || !cardElement || docked?.answer === wayAnswer) return;
    const stage = stageRef.current?.getBoundingClientRect();
    if (!stage) return;
    const slugs = new Set<string>([wayAnswer.from, wayAnswer.to]);
    for (const each of wayAnswer.answer.ways) for (const hop of each.hops) slugs.add(hop.from).add(hop.to);
    const free = { left: listCover, top: 0, right: stage.width - rightCover, bottom: stage.height - KEY_INSET_PX };
    const height = cardElement.getBoundingClientRect().height + CARD_EDGE_PX;
    setDocked({ answer: wayAnswer, side: wayCardSide(free, controls.current?.screenBox(slugs) ?? null, height) });
  }, [cardElement, docked, listCover, rightCover, wayAnswer]);
  const captionWords = useMemo<CaptionWords>(
    () => ({
      count: (type, count) => t('map.caption.count', { type: t(`types.${type}`), count }),
      total: (count) => t('map.caption.total', { count }),
      signal: (kind, count) => t(`map.caption.${kind}`, { count }),
    }),
    [t],
  );
  // A new answer takes the focus to its card once the card is docked and shown (a hidden card
  // cannot take it), so Tab walks its documents and Escape ends it.
  const wayShown = wayAnswer !== null && docked?.answer === wayAnswer;
  useEffect(() => {
    if (wayShown) wayHeadingRef.current?.focus({ preventScroll: true });
  }, [wayShown, wayAnswer]);
  const askWay = (from: string, to: string) => {
    if (from === to) return;
    way.ask(from, to);
    select(null);
  };
  const endWay = useCallback(() => {
    if (cardElement?.contains(window.document.activeElement)) controls.current?.focusDocument(null);
    way.end();
  }, [cardElement, way]);
  const startWayPicking = (from: string) => {
    leavePicking();
    way.startPicking(from);
    // Find asks for the other end, so what is typed next goes there; the map takes a press as well.
    intent.focus(findRef, { preventScroll: true });
  };
  const findOpen = state === 'ready' && joining === null && adding === null;
  useTypingShortcuts([
    {
      combo: { key: '/' },
      disabled: !findOpen,
      onFire: () => {
        if (window.document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) return;
        if (!listShown && !shownSheet) return openFind();
        // A query left from before is selected, so the first key typed replaces it.
        findRef.current?.focus({ preventScroll: true });
        findRef.current?.select();
      },
    },
  ]);

  const startPicking = useCallback((from: string) => {
    way.leavePicking();
    way.end();
    setPickingFrom(from);
    setCannotJoin(null);
  }, [way]);
  /** Draw relation from the panel: Find asks for the other end, as for a way. A drag from the ring keeps the hand on the map. */
  const drawFrom = (from: string) => {
    startPicking(from);
    intent.focus(findRef, { preventScroll: true });
  };

  const pick = (target: string | null) => {
    if (way.pickingFrom) {
      // The way's other end: the ground leaves the pick, the start itself changes nothing.
      if (target === null) way.leavePicking();
      else askWay(way.pickingFrom, target);
      return;
    }
    if (target === null || !pickingDocument) {
      leavePicking();
      return;
    }
    const to = mapDocuments.get(target);
    if (!to || !table) return;
    const options = relationOptions(pickingDocument, to, table);
    if (options.length === 0) {
      setCannotJoin(target);
      return;
    }
    leavePicking();
    setJoining({ rootPath, from: pickingDocument, to, options });
  };
  /** A document chosen in Find is the other end while a way or a relation is being picked, else the selection. */
  const chooseFound = (slug: string) => {
    if (mapPicking) {
      if (slug !== mapPicking.from) pick(slug);
    } else select(slug, 'keyboard');
  };
  const submitRelation = async (submission: RelationSubmission): Promise<HandRefusal | null> => {
    const refused = await addRelation({ ...submission.option, basis: submission.basis, by: submission.by, when: submission.when, sentence: submission.sentence });
    if (!refused) setJoining(null);
    return refused;
  };
  const showTaken = (slug: string) => {
    setAdding(null);
    setJoining(null);
    select(slug, 'keyboard');
  };

  // Another folder's address answers as an unknown one does; thrown after every hook has run.
  if (mode === 'local' && vault.status === 'loaded' && !organizationFolder) throw notFound();

  const letGoOnEscape = (event: KeyboardEvent) => {
    // The description's field let its own edit go with this press.
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (picking || way.pickingFrom) {
      event.stopPropagation();
      leavePicking();
      way.leavePicking();
      return;
    }
    if (shownDocument !== null) {
      event.stopPropagation();
      closePanel();
      return;
    }
    if (wayAnswer) {
      event.stopPropagation();
      endWay();
      return;
    }
    if (!shownSheet || !areListsOpened) return;
    event.stopPropagation();
    controls.current?.focusDocument(null);
    setAreListsOpened(false);
  };
  const basisWord = (basis: Basis) => t(basis);
  const addButton = (testId: string) => (
    <Button
      type="button"
      size={state === 'empty' ? 'lg' : 'sm'}
      variant="outline"
      disabled={!canWrite}
      aria-haspopup="dialog"
      data-testid={testId}
      onClick={addFromHeader}
      className="gap-2"
    >
      {state === 'empty' ? <PenLine size={ICON_SIZE.sm} aria-hidden /> : <Plus size={ICON_SIZE.sm} aria-hidden />}
      {state === 'empty' ? t('start.byHand') : t('map.hand.add')}
    </Button>
  );
  // The last hand write stays undoable from the panel of a document it touched.
  const removed = lastHandWrite && 'removed' in lastHandWrite.receipt ? lastHandWrite.receipt : null;
  const unreadProblems = state === 'ready' && read.value && unreadFiles(read.value.problems).length > 0 ? read.value.problems : null;
  const undoHere = lastHandWrite && selectedSlug && lastHandWrite.touched.has(selectedSlug) ? lastHandWrite.receipt : null;

  const find = (
    <MapFind
      documents={documents ?? []}
      documentOf={documentOf}
      typeLabel={typeLabel}
      picking={wayPickingDocument ? { title: wayPickingDocument.title, purpose: 'way' } : pickingDocument ? { title: pickingDocument.title, purpose: 'relation' } : null}
      onChoose={chooseFound}
      onEscape={() => controls.current?.focusDocument(null)}
      onMark={setMarkedInFind}
      inputRef={findRef}
    />
  );
  const panelOf = (place?: PanelInPlace) => (shownDocument ? (
    <DocumentPanel
      key={shownDocument.slug}
      mapDocument={shownDocument}
      document={panel.shown?.detail ?? null}
      connections={place?.connections ?? connections}
      place={place}
      holderUnread={unreadHolders.has(shownDocument.slug)}
      relationLabel={relationLabel}
      arrivingLabel={place ? arrivingLabel : undefined}
      panelRef={panelRef}
      takeFocus={focusPanelOf === shownDocument.slug}
      onSelect={walkTo}
      onClose={closePanel}
      onDrawRelation={canChange ? () => (picking ? leavePicking() : drawFrom(shownDocument.slug)) : undefined}
      drawing={picking === shownDocument.slug}
      onFindWay={canChange ? () => (way.pickingFrom ? way.leavePicking() : startWayPicking(shownDocument.slug)) : undefined}
      findingWay={way.pickingFrom === shownDocument.slug}
      onDescribe={canWrite ? (text, shown) => describe(shownDocument.slug, shownDocument.title, text, shown) : undefined}
      isGone={panelIsGone}
      onHoldsWords={setHoldsInPlace}
      writeBlocked={turnRunning ? t('turnRunning') : null}
      removal={canChange ? { namedBy, look: () => lookAt(shownDocument.slug), onRemove: (seen) => removeDocument(shownDocument, seen) } : undefined}
      ruling={canChange ? { detailOf: (slug) => read.value?.details.get(slug) ?? null, ask: askRuleOut, onRuleOut: ruleOut } : undefined}
      handUndo={undoHere ? () => void undoHandWrite(undoHere) : null}
    />
  ) : null);
  /* The stage's notes, one under another; the fitted map keeps clear of them, and the sheet stands under them. The line that asks which document stands in their place, and they keep their room, so the map holds still under the hand. */
  const notes = (removed || unreadProblems) && !(wayCard && !shownSheet) && state !== 'loading' ? (
    <div
      ref={setNotesElement}
      data-testid="organization-map-notes"
      className={shownSheet ? 'flex flex-none flex-wrap items-start gap-1.5 px-3 pt-3' : `pointer-events-none absolute top-4 z-10 flex flex-col items-start gap-1.5 ${pickLine ? 'invisible' : ''}`}
      style={shownSheet ? undefined : { left: state === 'ready' ? topLineLeft : LIST_PANEL_INSET_PX, right: rightCover + EDGE_INSET_PX }}
    >
      {/* A removed document has no panel to offer its Undo, so the stage does. */}
      {removed ? (
        <LastHandWriteLine
          label={t('map.hand.handLine')}
          what={t('map.hand.remove.done', { title: removed.title })}
          undoLabel={t('undo')}
          closeLabel={t('close')}
          onUndo={() => void undoHandWrite(removed)}
          onLetGo={letGoOfLast}
          className={`py-1 pr-1 ${NOTE_CARD}`}
        />
      ) : null}
      {unreadProblems ? (
        <UnreadFilesNote problems={unreadProblems} className={`max-w-[26rem] py-2 pr-3 ${NOTE_CARD}`} />
      ) : null}
    </div>
  ) : null;

  return (
    <main
      ref={mainRef}
      id="main"
      tabIndex={-1}
      data-testid="organization-map-page"
      data-organization-map-state={state}
      onKeyDown={letGoOnEscape}
      className="on-map-ground flex min-h-0 flex-1 flex-col overflow-hidden bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
    >
      <PageHeaderBar
        title={tRail('map')}
        tabs={shownSheet ? <div className="w-70 max-w-full">{find}</div> : undefined}
        actions={state === 'ready' ? (
          <>
            {unitSheet && rootPath ? <LayoutSwitch isFree={isLaidOutFreely} onChoose={(isFree) => writeIsLaidOutFreely(rootPath, isFree)} /> : null}
            {addButton('organization-map-add')}
          </>
        ) : null}
      />
      <div ref={stageRef} data-testid="organization-map-stage" className={`relative flex min-h-0 flex-1 overflow-hidden ${shownSheet ? 'flex-col' : ''}`}>
      {notes}
      {shownSheet && read.value ? (
        <SheetView
          sheet={shownSheet}
          rootPath={rootPath}
          documents={mapDocuments}
          read={read.value}
          connections={connections}
          selected={shownDocument}
          panel={panelOf}
          mapPicking={mapPicking}
          pick={pickLine}
          onPick={pick}
          ways={mapWays}
          wayCard={wayCard}
          relationLabel={relationLabel}
          arrivingLabel={arrivingLabel}
          basisWord={basisWord}
          onSelect={select}
          onEndWay={endWay}
          wayHeadingRef={wayHeadingRef}
          wayCardRef={setCardElement}
          controlsRef={controls}
          areListsOpened={areListsOpened}
          onListsOpened={setAreListsOpened}
          marked={markedInFind}
        />
      ) : state === 'ready' && read.value && documents ? (
        <>
          <OrganizationMap
            documents={documents}
            links={read.value.map.links}
            selectedSlug={selectedSlug}
            onSelect={select}
            onMoved={onMoved}
            relationLabel={relationLabel}
            typeLabel={typeLabel}
            label={t('map.label', { count: read.value.map.documents.length })}
            rightInsetPx={rightCover}
            leftInsetPx={listCover}
            bottomInsetPx={KEY_INSET_PX + (wayCard && cardElement && cardSide === 'bottom' ? cardHeight + CARD_EDGE_PX : 0)}
            captionWords={captionWords}
            onLitChange={setMapLit}
            controlsRef={controls}
            onGroundDoublePress={canWrite ? ({ world, screen }) => openAdd(screen, world) : undefined}
            picking={mapPicking}
            onPickStart={canWrite ? startPicking : undefined}
            onPick={pick}
            ways={mapWays}
            topInsetPx={wayCard && cardElement && cardSide === 'top' ? cardHeight + CARD_EDGE_PX : notesBottom}
          />
          {listShown ? <MapListPanel
            documents={documents}
            onShowUnit={(slug) => controls.current?.showUnit(slug)}
            find={find}
          /> : (
            <div className="absolute top-4 z-20 flex" style={{ left: LIST_PANEL_INSET_PX }}>
              <Tooltip content={t('map.stage.showList')} side="bottom">
                <ChromeTile icon={<PanelLeftOpen />} title="" aria-label={t('map.stage.showList')} onClick={openFind} data-testid="organization-map-show-list" />
              </Tooltip>
            </div>
          )}
          {wayAnswer && wayCard ? (
            <div
              data-testid="organization-map-way-dock"
              data-side={cardSide}
              className={`pointer-events-none absolute z-20 flex justify-center ${cardSide === 'top' ? 'items-start' : 'items-end'}`}
              style={{
                left: topLineLeft,
                right: rightCover + EDGE_INSET_PX + (cardSide === 'bottom' ? ZOOM_COLUMN_PX : 0),
                top: CARD_EDGE_PX,
                bottom: KEY_INSET_PX,
                visibility: docked?.answer === wayAnswer ? undefined : 'hidden',
              }}
            >
              <div className="flex max-h-full min-w-0 max-w-full">
                <WayCard
                  card={wayCard}
                  from={mapDocuments.get(wayAnswer.from)!}
                  to={mapDocuments.get(wayAnswer.to)!}
                  joinsNothing={read.value.map.links.length === 0}
                  documentOf={documentOf}
                  relationLabel={relationLabel}
                  basisWord={basisWord}
                  onSelect={select}
                  onClose={endWay}
                  headingRef={wayHeadingRef}
                  cardRef={setCardElement}
                />
              </div>
            </div>
          ) : null}
          {pickLine ? (
            <div className="pointer-events-none absolute top-4 z-20 flex" style={{ left: topLineLeft, right: rightCover + EDGE_INSET_PX }}>
              <p
                role="status"
                data-testid={pickLine.testId}
                className={`flex min-w-0 max-w-full items-center gap-2 pr-1.5 text-body leading-body ${NOTE_CARD} py-1`}
              >
                <span className="min-w-0 break-words [word-break:keep-all]">{pickLine.words}</span>
                <button type="button" data-testid={`${pickLine.testId.replace(/-line$/u, '')}-cancel`} onClick={pickLine.onCancel} className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: 'flex-none border-transparent' })}>
                  {t('map.hand.pickCancel')}
                </button>
              </p>
            </div>
          ) : null}
          {/* The list opened again beside the panel takes the key's room. */}
          {tight && listShown ? null : <MapKey lit={mapLit} leftPx={listCover} rightPx={rightCover + ZOOM_COLUMN_PX} />}
          <MapZoomControls controls={controls} rightPx={rightCover + EDGE_INSET_PX} />
          {panelOf()}
        </>
      ) : state === 'loading' ? (
        <WaitStage mark="orbit" delayed title={t('map.loading')} data-testid="organization-map-loading" />
      ) : state === 'failed' ? (
        <WaitStage
          title={t('readFailed')}
          data-testid="organization-map-failed"
          action={(
            <Button type="button" variant="outline" className="mt-5" onClick={read.retry} data-testid="organization-map-read-again">
              {t('readAgain')}
            </Button>
          )}
        />
      ) : (
        // The add form stands where the stage's words do, so the stage steps back while it is open.
        <div className={`flex flex-1 items-center justify-center transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none ${adding ? 'opacity-0' : ''}`} data-stepped-back={adding ? true : undefined}>
          <EmptyMapStage rootPath={rootPath} addButton={addButton('organization-map-empty-add')} />
        </div>
      )}
      {adding ? (
        <AddNodePopover
          at={adding.at}
          folder={rootPath}
          defaultType={adding.kind ?? typeToMake()}
          onSubmit={submitNode}
          onClose={closeAdd}
          onShowTaken={showTaken}
          documentOf={documentOf}
        />
      ) : null}
      </div>
      {joining ? (
        <RelationDialog
          open
          from={joining.from}
          to={joining.to}
          options={joining.options}
          roles={roles}
          today={todayStamp()}
          documentOf={documentOf}
          onSubmit={submitRelation}
          onClose={() => setJoining(null)}
          onShowTaken={showTaken}
        />
      ) : null}
    </main>
  );
}

/** Every unit at once, or the map a person lays out; only a folder large enough for the sheet has the choice. */
function LayoutSwitch({ isFree, onChoose }: { isFree: boolean; onChoose: (isFree: boolean) => void }) {
  const t = useTranslations('organization');
  return (
    <ChromeGroup aria-label={t('map.sheet.layoutLabel')} className={CHROME_GROUP_ON_BAR}>
      <ChromeSegment active={!isFree} aria-pressed={!isFree} onClick={() => onChoose(false)} data-testid="organization-map-at-once">{t('map.sheet.atOnce')}</ChromeSegment>
      <ChromeSegment active={isFree} aria-pressed={isFree} onClick={() => onChoose(true)} data-testid="organization-map-freely">{t('map.sheet.freely')}</ChromeSegment>
    </ChromeGroup>
  );
}

/** What an empty map asks for first, whichever screen the form is opened from. */
const FIRST_KIND = 'unit';

/** The map of a folder with no document: its own component, so an agent is looked for only while it shows. */
function EmptyMapStage({ rootPath, addButton }: { rootPath: string | null; addButton: ReactNode }) {
  const t = useTranslations('organization');
  const { route } = useOrganizationAgent(rootPath);
  return (
    <StartStage
      testId="organization-map-empty"
      art={() => <SevenTypes />}
      title={t('map.emptyTitle')}
      rootPath={rootPath}
      agentMissing={route === 'unavailable'}
      kind={FIRST_KIND}
      byHand={addButton}
    />
  );
}

const SEVEN_TYPES: readonly OrganizationMapDocumentType[] = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'];

/** The empty stage's art: the seven signs the map will draw, faint, on a ring of quiet lines. */
function SevenTypes() {
  const size = 132;
  const ring = 50;
  const points = SEVEN_TYPES.map((type, index) => {
    const angle = (index / SEVEN_TYPES.length) * Math.PI * 2 - Math.PI / 2;
    return { type, x: size / 2 + Math.cos(angle) * ring, y: size / 2 + Math.sin(angle) * ring };
  });
  return (
    <div aria-hidden className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 text-[color:var(--organization-map-link)]">
        {points.map((point, index) => {
          const next = points[(index + 2) % points.length];
          return <line key={point.type} x1={point.x} y1={point.y} x2={next.x} y2={next.y} stroke="currentColor" strokeWidth="1" strokeDasharray={index % 3 === 0 ? undefined : index % 3 === 1 ? '5 4' : '0.01 4'} strokeLinecap="round" />;
        })}
      </svg>
      {points.map((point) => (
        <span
          key={point.type}
          className="absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[color:var(--organization-map-node-ring)] bg-[color:var(--organization-map-node-fill)] text-[color:var(--organization-map-glyph)]"
          style={{ left: point.x, top: point.y }}
        >
          <TypeGlyphSvg type={point.type} size={14} />
        </span>
      ))}
    </div>
  );
}
