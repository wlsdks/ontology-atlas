import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';

import { stepCamera, type CameraAxes, type CameraTarget } from '@/shared/lib/map-canvas/camera/camera';
import { projectFlickLanding, sampleReleaseVelocity } from '@/shared/lib/map-canvas/camera/momentum';
import { listenForGesturePinch } from '@/shared/lib/map-canvas/pointer/gesture-pinch';
import { KEY_ZOOM_STEP, keyboardZoomIntent } from '@/shared/lib/map-canvas/pointer/keyboard-zoom';
import { computeGrabOffsetWorld, computePinWorld, type WorldOffset } from '@/shared/lib/map-canvas/pointer/node-drag';
import {
  INITIAL_POINTER_MACHINE_STATE,
  resolveClickAction,
  transitionPointerState,
  type PointerMachineState,
} from '@/shared/lib/map-canvas/pointer/pointer-state-machine';
import {
  computeWheelZoomFactor,
  createPinchWheelStream,
  normalizeWheelDeltaY,
  readPinchWheel,
  shouldIgnoreWheelGlide,
} from '@/shared/lib/map-canvas/pointer/wheel';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

import { ARRIVAL_ZOOM_FROM, membersIn, stepArrival, unitsIn } from '../model/arrival';
import { createFrameLoop, type FrameLoop } from '../model/frame-loop';
import { animationFrames } from '@/shared/lib/scheduling/frame-loop';
import { documentAt, onSelectionRing } from '../model/hit-test';
import {
  boundsOf,
  cameraAt,
  cameraAtRest,
  fitTarget,
  revealTarget,
  screenToWorld,
  viewOf,
  worldToScreen,
  zoomTargetAbout,
  type CoveredEdges,
  type Viewport,
  type WorldBounds,
} from '../model/map-camera';
import { createLineRouter, type LineRoute, type LineRouter } from '../model/line-route';
import { sceneExtent, scenePools, sceneRooms } from '../model/map-scene';
import {
  beginNodeDrag,
  createNodeMotion,
  drawnPosition,
  forgetRemoved,
  moveDraggedNode,
  neighbourMap,
  releaseNodeDrag,
  stepNodeMotion,
  type NodeMotion,
} from '../model/node-motion';
import type { MapPoint, MapPosition, OrganizationMapDocument, OrganizationMapDocumentType, OrganizationMapLink } from '../model/organization-map-input';
import { finitePositions, placeDocuments, placementChanged } from '../model/placement';
import { forgetRemovedEmphasis, litSet, stepEmphasis, stepLineLit, stubAngles } from '../model/map-focus';
import { markRadius } from '../model/title-box';
import { captionParts, familyHues, type CaptionSignal } from '../model/unit-places';
import { stepWayLight, wayLightOf, type MapWays, type WayLight } from '../model/way-light';
import { differingEnds, paintOrganizationMap, PaintScratch, titleRoomWidth, type MapCaption, type MapPool, type OrganizationMapFrameReport } from './paint-organization-map';
import { readOrganizationMapTokens, type OrganizationMapTokens } from './read-organization-map-tokens';
import { useOrganizationMapTestability, type OrganizationMapTestability } from './use-organization-map-testability';

export interface OrganizationMapProps {
  documents: readonly OrganizationMapDocument[];
  links: readonly OrganizationMapLink[];
  selectedSlug: string | null;
  /** `keyboard`: chosen from the documents' button list, so the page may move the focus to what it opens. */
  onSelect: (slug: string | null, via?: 'keyboard') => void;
  /** Every shown document's place, after new documents are placed and after a drop. */
  onMoved: (positions: MapPosition[]) => void;
  relationLabel: (says: string) => string;
  typeLabel: (type: OrganizationMapDocument['type']) => string;
  /** The canvas's accessible name, with the count of documents. */
  label: string;
  /**
   * Screen pixels at the right the open panel covers (0 when closed): a pressed document and its
   * neighbours under it, or off the ground it leaves, glide into that ground.
   */
  rightInsetPx?: number;
  /** Whether some line is lit (under the pointer, keyboard focus or pressed), each time that changes: the key shows the bases then. */
  onLitChange?: (lit: boolean) => void;
  /** The zoom buttons' hold on the camera: the same moves as `0`, `+` and `-` on the canvas. */
  controlsRef?: Ref<OrganizationMapControls>;
  /** A double press on empty ground: the place in world units, and in pixels from the map's top left. */
  onGroundDoublePress?: (at: { world: MapPoint; screen: MapPoint }) => void;
  /**
   * The pick-a-target state: a line follows the pointer from `from`; documents outside `joinable`
   * recede (`null`: nothing recedes yet). The documents' buttons pick instead of selecting.
   */
  picking?: MapPicking | null;
  /** A press on the selected document's ring: the pick-a-target state starts from it. */
  onPickStart?: (from: string) => void;
  /**
   * In the pick-a-target state: the document pressed, or a ring drag let go on, or `null` for a press
   * on the ground, a drag let go elsewhere, or a cancelled drag, each of which leaves the state.
   */
  onPick?: (target: string | null) => void;
  /**
   * The answered ways. While set, their documents and lines keep full ink and the rest recede, a
   * light travels each way once, hop by hop, the two ends wear the selected ring, and the camera
   * makes room for every document on them. With no way, the ends and the nearest documents keep it.
   */
  ways?: MapWays | null;
  /** Screen pixels at the top the way card covers (0 without it): the ways' documents are kept below it. */
  topInsetPx?: number;
  /** Screen pixels at the left the floating list covers: the fit and every reveal keep clear of it. */
  leftInsetPx?: number;
  /** Screen pixels at the bottom the key, or a way card docked there, covers. */
  bottomInsetPx?: number;
  /** The words of a unit's caption: a count by type, the total, a signal's count. */
  captionWords?: CaptionWords;
}

export interface CaptionWords {
  count: (type: OrganizationMapDocumentType, count: number) => string;
  total: (count: number) => string;
  signal: (kind: CaptionSignal, count: number) => string;
}

export interface MapPicking {
  from: string;
  joinable: ReadonlySet<string> | null;
  /** What the pick is for: a relation to draw (the default) or a way to find, whose pending line is dotted. */
  purpose?: 'relation' | 'way';
}

export interface OrganizationMapControls {
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Focus a document's button in the list, or the canvas when it is no longer drawn. */
  focusDocument: (slug: string | null) => void;
  /** The world point at the middle of what the map shows clear of the panel. */
  centre: () => MapPoint;
  /** Moves the camera to a unit: its hub and the documents whose home it is, in the free ground. */
  showUnit: (slug: string) => void;
  /** The box round the given documents on screen now, in the map's pixels, or `null`. */
  screenBox: (slugs: Iterable<string>) => { left: number; top: number; right: number; bottom: number } | null;
}

/** The camera's glide after a flick: the spring's ω is 1/τ, so the glide is one exponential, as a scroll view's. */
const MOMENTUM_TAU_MS = MOTION.base.duration * 1000;
const DRAG_HISTORY_MS = 120;
/** How long a frame may spend routing lines before it draws. */
const ROUTE_SLICE_MS = 4;
const STRAIGHT_ROUTE: LineRoute = { along: 0.5, bend: 0, blocked: false };

interface PointerGesture {
  pointerId: number;
  down: { x: number; y: number };
  grabbed: string | null;
  grabOffset: WorldOffset | null;
  cameraAtDown: { x: number; y: number };
  history: Array<{ x: number; y: number; t: number }>;
  draggingNode: boolean;
  /** Started on the selected document's ring: draws a relation, never pans or moves a node. */
  relationFrom: string | null;
  /** Moved past the press hysteresis: a relation drag's release picks where it lands. */
  moved: boolean;
}

/**
 * The organization map: documents as nodes, relations as lines, moved by hand on the shared camera
 * and pointer core. Positions come in; nothing is laid out here. A canvas plus a visually hidden
 * list of the documents as buttons, which select as a press does.
 */
export function OrganizationMap(props: OrganizationMapProps) {
  const { documents, links, selectedSlug, label, typeLabel } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [keyboardSlug, setKeyboardSlug] = useState<string | null>(null);

  const live = useRef({
    props,
    reducedMotion,
    keyboardSlug: null as string | null,
    tokens: null as OrganizationMapTokens | null,
    viewport: { width: 0, height: 0 } as Viewport,
    dpr: 1,
    camera: cameraAt({ tx: 0, ty: 0, tscale: 1 }) as CameraAxes,
    target: { tx: 0, ty: 0, tscale: 1 } as CameraTarget,
    angularFrequency: 15,
    scaleMin: 0.05,
    fitted: false,
    /** The target the last fit set. While `target` is still it, nobody has moved the view since. */
    fit: null as CameraTarget | null,
    motion: createNodeMotion(new Map()) as NodeMotion,
    neighbours: new Map<string, Set<string>>(),
    degree: new Map<string, number>(),
    stubAngle: new Map<string, number>(),
    differs: new Set<string>() as ReadonlySet<string>,
    emphasis: new Map<string, number>(),
    lineLit: new Map<string, number>(),
    /** What `onLitChange` last said. */
    litSaid: false,
    hovered: null as string | null,
    /** The pointer over the canvas in its pixels, or `null` once it leaves. */
    pointer: null as MapPoint | null,
    machine: INITIAL_POINTER_MACHINE_STATE as PointerMachineState,
    gesture: null as PointerGesture | null,
    pinchWheel: createPinchWheelStream(),
    loop: null as FrameLoop | null,
    textWidths: new Map<string, number>(),
    /** Where the pending relation's line ends, in world units: the pointer, while picking. */
    pendingAt: null as MapPoint | null,
    /** The answered ways' light, or `null`. */
    way: null as WayLight | null,
    /** Each link's route clear of marks and titles, by its index; routed when positions settle. */
    routes: [] as LineRoute[],
    /** Routing in progress, a slice a frame, or `null` once every line is routed. */
    router: null as LineRouter | null,
    lastLinks: [] as readonly OrganizationMapLink[],
    /** A drag moved documents since the routes were made: route again once they settle. */
    routesStale: false,
    familyOf: new Map<string, string | null>(),
    hues: new Map<string, number>(),
    pools: [] as MapPool[],
    captions: new Map<string, MapCaption>(),
    /** The box round every mark and title, which the camera fits. */
    extent: null as WorldBounds | null,
    scratch: new PaintScratch(),
    /** 0 to 1: how far opening has settled (`arrival.ts`). */
    arrival: 1,
  });
  // The frame loop and handlers read the latest props through the ref; written after each render.
  useLayoutEffect(() => {
    live.current.props = props;
    live.current.reducedMotion = reducedMotion;
    live.current.keyboardSlug = keyboardSlug;
  });

  useImperativeHandle(props.controlsRef, () => {
    const state = live.current;
    const zoomCentre = (factor: number) =>
      zoomAbout(state, { x: state.viewport.width / 2, y: state.viewport.height / 2 }, factor, state.tokens?.cameraAngfreqTransition);
    return {
      fit: () => {
        fitAll(state, false);
        state.loop?.wake();
      },
      zoomIn: () => zoomCentre(KEY_ZOOM_STEP),
      zoomOut: () => zoomCentre(1 / KEY_ZOOM_STEP),
      focusDocument: (slug) => {
        const button = slug ? containerRef.current?.querySelector<HTMLButtonElement>(`button[data-slug="${CSS.escape(slug)}"]`) : null;
        (button ?? canvasRef.current)?.focus({ preventScroll: true });
      },
      centre: () => {
        const covered = coveredOf(state);
        return screenToWorld(viewOf(state.camera), state.viewport, { x: covered.left + (state.viewport.width - covered.left - covered.right) / 2, y: covered.top + (state.viewport.height - covered.top - covered.bottom) / 2 });
      },
      showUnit: (slug) => {
        showUnit(state, slug);
        state.loop?.wake();
      },
      screenBox: (slugs) => {
        const view = viewOf(state.camera);
        let box: { left: number; top: number; right: number; bottom: number } | null = null;
        for (const slug of slugs) {
          const place = drawnPosition(state.motion, slug);
          if (!place) continue;
          const at = worldToScreen(view, state.viewport, place);
          if (!box) box = { left: at.x, top: at.y, right: at.x, bottom: at.y };
          else {
            box.left = Math.min(box.left, at.x);
            box.top = Math.min(box.top, at.y);
            box.right = Math.max(box.right, at.x);
            box.bottom = Math.max(box.bottom, at.y);
          }
        }
        return box;
      },
    };
  }, []);

  const testability = useRef<OrganizationMapTestability | null>(null);
  useOrganizationMapTestability(testability);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const state = live.current;
    state.tokens = readOrganizationMapTokens(canvas);
    const frame = (dt: number) => {
      const tokens = state.tokens!;
      let moving = false;
      if (state.reducedMotion) state.camera = cameraAt(state.target);
      else {
        state.camera = stepCamera({
          camera: state.camera,
          target: state.target,
          dt,
          damping: 1,
          angularFrequency: state.angularFrequency,
          scaleMin: state.scaleMin,
          scaleMax: tokens.scaleMax,
          isDragging: state.gesture !== null,
        });
        if (cameraAtRest(state.camera, state.target)) state.camera = cameraAt(state.target);
        else moving = true;
      }
      const degreeOf = (slug: string) => state.degree.get(slug) ?? 0;
      const nodesMoving = stepNodeMotion(state.motion, dt, state.reducedMotion, tokens.motion, degreeOf);
      if (nodesMoving) moving = true;
      if (state.arrival < 1) {
        state.arrival = state.reducedMotion ? 1 : stepArrival(state.arrival, dt);
        moving = true;
      }
      // A drag's lines keep their shape while it moves; once everything settles they are routed again.
      if (nodesMoving || state.gesture?.draggingNode) state.routesStale = true;
      if (nodesMoving) relightPools(state, canvas);
      else if (state.routesStale && !state.gesture?.draggingNode) reroute(state, canvas);
      if (state.router) {
        const started = performance.now();
        if (state.router.step(() => performance.now() - started < ROUTE_SLICE_MS)) state.router = null;
        else moving = true;
      }
      const picking = state.props.picking;
      const way = state.way;
      if (way && stepWayLight(way, dt, state.reducedMotion)) moving = true;
      const lit = picking ? pickLit(picking, state.motion.places) : way ? way.documents : litSet(state.props.selectedSlug, state.neighbours, state.motion.places);
      if (stepEmphasis(state.emphasis, state.props.documents, lit, tokens.recedeAlpha, dt, state.reducedMotion)) moving = true;
      // While ways are lit, a selection made from their card lights no lines of its own.
      const selected = !way && state.motion.places.has(state.props.selectedSlug ?? '') ? state.props.selectedSlug : null;
      if (stepLineLit(state.lineLit, state.props.documents, state.hovered, state.keyboardSlug, selected, dt, state.reducedMotion)) moving = true;
      const anyLit = way !== null || hasLines(state.degree, state.hovered) || hasLines(state.degree, state.keyboardSlug) || hasLines(state.degree, selected);
      if (anyLit !== state.litSaid) {
        state.litSaid = anyLit;
        state.props.onLitChange?.(anyLit);
      }
      paint();
      return moving;
    };
    const lineLitOf = (slug: string) => state.lineLit.get(slug) ?? 0;
    const paint = (report: OrganizationMapFrameReport | null = null) => {
      const context = canvas.getContext('2d');
      if (!context || state.viewport.width === 0) return;
      paintOrganizationMap({
        ctx: context,
        viewport: state.viewport,
        dpr: state.dpr,
        view: viewOf(state.camera),
        documents: state.props.documents,
        links: state.props.links,
        positionOf: (slug) => drawnPosition(state.motion, slug),
        emphasisOf: (slug) => (state.emphasis.get(slug) ?? 1) * arrivalOf(state, slug),
        lineLitOf,
        differsSlugs: state.differs,
        pointer: state.pointer,
        selectedSlug: state.props.selectedSlug,
        hoveredSlug: state.hovered,
        keyboardSlug: state.keyboardSlug,
        stubAngleOf: (slug) => state.stubAngle.get(slug) ?? -Math.PI / 4,
        tokens: state.tokens!,
        relationLabel: state.props.relationLabel,
        typeLabel: state.props.typeLabel,
        textWidths: state.textWidths,
        pending: pendingLine(state),
        pendingWay: state.props.picking?.purpose === 'way',
        wayLight: state.way,
        routes: state.routes,
        familyOf: (slug) => state.familyOf.get(slug),
        pools: state.pools,
        poolsIn: unitsIn(state.arrival),
        captions: state.captions,
        scratch: state.scratch,
        report,
      });
    };
    const loop = createFrameLoop(frame, animationFrames);
    state.loop = loop;
    testability.current = {
      pointOf: (slug) => {
        const position = drawnPosition(state.motion, slug);
        if (!position) return null;
        const rect = canvas.getBoundingClientRect();
        const at = worldToScreen(viewOf(state.camera), state.viewport, position);
        return { x: rect.left + at.x, y: rect.top + at.y };
      },
      isAsleep: () => loop.isAsleep(),
      frame: () => {
        const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
        // The report allocates its own rows: it is never painted by the frame loop.
        paint(report);
        const rect = canvas.getBoundingClientRect();
        return { ...report, canvas: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } };
      },
    };
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const isOtherSize = rect.width !== state.viewport.width || rect.height !== state.viewport.height;
      state.viewport = { width: rect.width, height: rect.height };
      state.dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * state.dpr));
      canvas.height = Math.max(1, Math.round(rect.height * state.dpr));
      if (state.fitted && isOtherSize) keepInView(state, canvas);
      fitOnFirstData(state);
      loop.wake();
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(container);
    const stopPinch = listenForGesturePinch(canvas, (ratio, clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      zoomAbout(state, { x: clientX - rect.left, y: clientY - rect.top }, ratio);
    });
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixelDeltaY = normalizeWheelDeltaY(event.deltaY, event.deltaMode, state.viewport.height);
      const pinch = readPinchWheel(state.pinchWheel, event);
      if (!pinch && shouldIgnoreWheelGlide(pixelDeltaY, event.ctrlKey)) return;
      const rect = canvas.getBoundingClientRect();
      zoomAbout(state, { x: event.clientX - rect.left, y: event.clientY - rect.top }, computeWheelZoomFactor(pixelDeltaY, { pinch }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    // Widths measured before the fonts arrived are a fallback face's: measure again once they load.
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    let mounted = true;
    const remeasure = () => {
      if (!mounted) return;
      state.textWidths.clear();
      reroute(state, canvas);
      loop.wake();
    };
    void fonts?.ready.then(remeasure);
    fonts?.addEventListener?.('loadingdone', remeasure);
    return () => {
      mounted = false;
      fonts?.removeEventListener?.('loadingdone', remeasure);
      loop.stop();
      state.loop = null;
      testability.current = null;
      observer?.disconnect();
      stopPinch();
      canvas.removeEventListener('wheel', onWheel);
    };
  }, []);

  useEffect(() => {
    const state = live.current;
    const before = state.motion.places;
    const placed = placeDocuments(before, documents);
    state.motion.places = placed;
    forgetRemoved(state.motion);
    forgetRemovedEmphasis(state.emphasis, placed);
    forgetRemovedEmphasis(state.lineLit, placed);
    state.neighbours = neighbourMap(links);
    state.degree = new Map(documents.map((document) => [document.slug, document.degree]));
    state.stubAngle = stubAngles(documents, placed, state.neighbours);
    state.differs = differingEnds(links);
    state.familyOf = new Map(documents.map((document) => [document.slug, document.family ?? null]));
    state.hues = familyHues(documents, state.tokens?.pools.length ?? 4);
    state.captions = captionsOf(documents, state.props.captionWords);
    if (canvasRef.current) reroute(state, canvasRef.current);
    // A re-read keeps the light where it was, so new link objects do not travel it again.
    if (state.way) {
      const clock = state.way.clock;
      state.way = state.props.ways ? wayLightOf(state.props.ways, links) : null;
      if (state.way) state.way.clock = clock;
    }
    fitOnFirstData(state);
    if (placementChanged(before, placed)) state.props.onMoved(positionsOf(state.motion));
    state.loop?.wake();
  }, [documents, links]);

  useEffect(() => {
    live.current.loop?.wake();
  }, [keyboardSlug, reducedMotion]);

  // Leaving the pick-a-target state takes its line with it; entering it lets the map recede.
  const pickingFrom = props.picking?.from ?? null;
  useEffect(() => {
    const state = live.current;
    if (pickingFrom === null) state.pendingAt = null;
    state.loop?.wake();
  }, [pickingFrom, props.picking?.joinable]);

  // A new answer starts its light from the first end; the camera makes room for every way.
  const ways = props.ways ?? null;
  useEffect(() => {
    const state = live.current;
    state.way = ways ? wayLightOf(ways, state.props.links) : null;
    state.loop?.wake();
  }, [ways]);

  useEffect(() => {
    const state = live.current;
    if (state.way) revealClearOfInset(state, canvasRef.current, [...state.way.documents]);
    else if (selectedSlug) revealClearOfInset(state, canvasRef.current, [selectedSlug, ...(state.neighbours.get(selectedSlug) ?? [])]);
    state.loop?.wake();
  }, [selectedSlug, props.rightInsetPx, props.topInsetPx, props.bottomInsetPx, ways]);

  // A note that arrives over the fitted view, or leaves it, fits it again; a view someone moved stays.
  useEffect(() => {
    const state = live.current;
    if (state.fit === null || state.target !== state.fit) return;
    fitAll(state, false);
    if (state.arrival === 0) state.camera = cameraAt({ ...state.target, tscale: state.target.tscale * ARRIVAL_ZOOM_FROM });
    state.loop?.wake();
  }, [props.topInsetPx]);

  const pointFrom = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = live.current;
    if (!state.tokens) return;
    // A second pointer, or a press after an up that never came, ends the live gesture as a cancel:
    // a node drag left held would pin its node and keep the loop awake at rest. A relation drag
    // cancelled so leaves the pick-a-target state, and this press does nothing more.
    if (state.gesture) {
      const wasRelation = state.gesture.relationFrom !== null;
      finishGesture(state, true, event.timeStamp);
      if (wasRelation) return;
    }
    if (event.button !== 0) return;
    delete event.currentTarget.dataset.keyboardFocus;
    const point = pointFrom(event);
    const view = viewOf(state.camera);
    const world = screenToWorld(view, state.viewport, point);
    const positionOf = (slug: string) => drawnPosition(state.motion, slug);
    const ringOf = ringFrom(state, world);
    const picking = state.props.picking;
    if (picking && !ringOf) {
      // While picking, a press chooses: a document is the target, the ground leaves the state.
      const hit = documentAt(world, state.props.documents, positionOf, view.scale, state.tokens);
      if (hit !== picking.from) state.props.onPick?.(hit);
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (ringOf) {
      state.pendingAt = world;
      state.gesture = {
        pointerId: event.pointerId,
        down: point,
        grabbed: null,
        grabOffset: null,
        cameraAtDown: { x: state.camera.x.value, y: state.camera.y.value },
        history: [],
        draggingNode: false,
        relationFrom: ringOf,
        moved: false,
      };
      if (picking?.from !== ringOf) state.props.onPickStart?.(ringOf);
      state.loop?.wake();
      return;
    }
    const hit = documentAt(world, state.props.documents, positionOf, view.scale, state.tokens);
    const place = hit ? drawnPosition(state.motion, hit) : null;
    state.machine = transitionPointerState(state.machine, { type: 'pointerdown', point, hitNodeId: hit }, state.tokens.hysteresisPx).next;
    state.gesture = {
      pointerId: event.pointerId,
      down: point,
      grabbed: hit,
      grabOffset: place ? computeGrabOffsetWorld(place.x, place.y, world.x, world.y) : null,
      cameraAtDown: { x: state.camera.x.value, y: state.camera.y.value },
      history: [{ ...point, t: event.timeStamp }],
      draggingNode: false,
      relationFrom: null,
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = live.current;
    if (!state.tokens) return;
    const point = pointFrom(event);
    state.pointer = point;
    const gesture = state.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.relationFrom !== null) {
      const view = viewOf(state.camera);
      const world = screenToWorld(view, state.viewport, point);
      const hovered = documentAt(world, state.props.documents, (slug) => drawnPosition(state.motion, slug), view.scale, state.tokens);
      const picking = gesture?.relationFrom != null || state.props.picking != null;
      if (gesture?.relationFrom != null && Math.hypot(point.x - gesture.down.x, point.y - gesture.down.y) > state.tokens.hysteresisPx) gesture.moved = true;
      const cursor = picking ? 'crosshair' : hovered ? 'pointer' : ringFrom(state, world) ? 'crosshair' : '';
      if (event.currentTarget.style.cursor !== cursor) event.currentTarget.style.cursor = cursor;
      if (hovered !== state.hovered || picking) {
        state.hovered = hovered;
        if (picking) state.pendingAt = world;
        state.loop?.wake();
      }
      return;
    }
    const wasPressed = state.machine.phase === 'pressed';
    state.machine = transitionPointerState(state.machine, { type: 'pointermove', point }, state.tokens.hysteresisPx).next;
    if (state.machine.phase !== 'dragging') return;
    if (wasPressed && gesture.grabbed) {
      beginNodeDrag(state.motion, gesture.grabbed, state.neighbours);
      gesture.draggingNode = true;
    }
    gesture.history.push({ ...point, t: event.timeStamp });
    while (gesture.history.length > 2 && gesture.history[0].t < event.timeStamp - DRAG_HISTORY_MS) gesture.history.shift();
    const scale = state.camera.scale.value;
    if (gesture.draggingNode && gesture.grabOffset) {
      const world = screenToWorld(viewOf(state.camera), state.viewport, point);
      moveDraggedNode(state.motion, computePinWorld(world.x, world.y, gesture.grabOffset));
    } else {
      const x = gesture.cameraAtDown.x - (point.x - gesture.down.x) / scale;
      const y = gesture.cameraAtDown.y - (point.y - gesture.down.y) / scale;
      state.camera = { ...state.camera, x: { value: x, velocity: 0 }, y: { value: y, velocity: 0 } };
      state.target = { ...state.target, tx: x, ty: y };
    }
    state.loop?.wake();
  };

  const endGesture = (event: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const state = live.current;
    if (state.gesture?.pointerId !== event.pointerId) return;
    finishGesture(state, cancelled, event.timeStamp);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const state = live.current;
    if (event.key === 'Escape' && state.props.picking) {
      event.stopPropagation();
      if (state.gesture) finishGesture(state, true, event.timeStamp);
      else state.props.onPick?.(null);
      return;
    }
    if (event.key === 'Escape' && state.props.selectedSlug !== null) {
      event.stopPropagation();
      state.props.onSelect(null);
      return;
    }
    if (event.target !== canvasRef.current) return;
    const intent = keyboardZoomIntent(event);
    if (!intent) return;
    event.preventDefault();
    if (intent.kind === 'fit') {
      fitAll(state, false);
      state.loop?.wake();
    } else zoomAbout(state, { x: state.viewport.width / 2, y: state.viewport.height / 2 }, intent.factor, state.tokens?.cameraAngfreqTransition);
  };

  return (
    <div ref={containerRef} className="absolute inset-0" onKeyDown={onKeyDown} data-testid="organization-map">
      <canvas
        ref={canvasRef}
        data-testid="organization-map-canvas"
        role="group"
        aria-label={label}
        tabIndex={0}
        className="block h-full w-full touch-none cursor-grab outline-none data-[keyboard-focus=true]:outline-2 data-[keyboard-focus=true]:outline-solid data-[keyboard-focus=true]:-outline-offset-2 data-[keyboard-focus=true]:outline-[color:var(--color-indigo-focus-ring)]"
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) event.currentTarget.dataset.keyboardFocus = 'true';
        }}
        onBlur={(event) => delete event.currentTarget.dataset.keyboardFocus}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onDoubleClick={(event) => {
          const state = live.current;
          if (!state.tokens || state.props.picking || !state.props.onGroundDoublePress) return;
          const point = pointFrom(event);
          const view = viewOf(state.camera);
          const world = screenToWorld(view, state.viewport, point);
          if (documentAt(world, state.props.documents, (slug) => drawnPosition(state.motion, slug), view.scale, state.tokens)) return;
          if (ringFrom(state, world)) return;
          state.props.onGroundDoublePress({ world, screen: point });
        }}
        onPointerUp={(event) => endGesture(event, false)}
        onPointerCancel={(event) => endGesture(event, true)}
        onLostPointerCapture={(event) => endGesture(event, true)}
        onPointerLeave={() => {
          live.current.pointer = null;
          if (live.current.hovered === null) return;
          live.current.hovered = null;
          live.current.loop?.wake();
        }}
      />
      <ul className="sr-only" aria-label={label}>
        {documents.map((document) => (
          <li key={document.slug}>
            <button
              type="button"
              aria-pressed={document.slug === selectedSlug}
              data-testid="organization-map-document"
              data-slug={document.slug}
              onClick={() => {
                if (props.picking) {
                  if (document.slug !== props.picking.from) props.onPick?.(document.slug);
                } else props.onSelect(document.slug, 'keyboard');
              }}
              onFocus={() => setKeyboardSlug(document.slug)}
              onBlur={() => setKeyboardSlug((current) => (current === document.slug ? null : current))}
            >
              {document.title}, {typeLabel(document.type)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type LiveState = {
  props: OrganizationMapProps;
  tokens: OrganizationMapTokens | null;
  viewport: Viewport;
  camera: CameraAxes;
  target: CameraTarget;
  fit: CameraTarget | null;
  angularFrequency: number;
  scaleMin: number;
  fitted: boolean;
  motion: NodeMotion;
  reducedMotion: boolean;
  routes: LineRoute[];
  /** The links `routes` are indexed by. */
  lastLinks: readonly OrganizationMapLink[];
  router: LineRouter | null;
  routesStale: boolean;
  familyOf: Map<string, string | null>;
  hues: Map<string, number>;
  pools: MapPool[];
  captions: Map<string, MapCaption>;
  extent: WorldBounds | null;
  textWidths: Map<string, number>;
  arrival: number;
};

type GestureState = LiveState & {
  machine: PointerMachineState;
  gesture: PointerGesture | null;
  loop: FrameLoop | null;
  pendingAt: MapPoint | null;
  hovered: string | null;
  keyboardSlug: string | null;
};

/** The selected document whose ring a press at `world` lands on, or `null`. */
function ringFrom(state: GestureState, world: MapPoint): string | null {
  const selected = state.props.selectedSlug;
  const tokens = state.tokens;
  if (!selected || !tokens || !state.props.onPickStart) return null;
  const document = state.props.documents.find((candidate) => candidate.slug === selected);
  const position = drawnPosition(state.motion, selected);
  if (!document || !position) return null;
  return onSelectionRing(world, document, position, state.camera.scale.value, tokens) ? selected : null;
}

/** Whether `slug` names a document some line meets. */
function hasLines(degree: ReadonlyMap<string, number>, slug: string | null): boolean {
  return slug !== null && (degree.get(slug) ?? 0) > 0;
}

/** While picking, the picked-from document and every one a relation can join keep full ink. */
function pickLit(picking: MapPicking, drawn: ReadonlyMap<string, unknown>): ReadonlySet<string> | null {
  if (!picking.joinable || !drawn.has(picking.from)) return null;
  return new Set([picking.from, ...picking.joinable]);
}

/**
 * The pending relation's line, in world units: from the picked-from document to the joinable
 * document under the pointer or the keyboard, else to the pointer. Reduced motion draws no line
 * that follows the pointer, only one that lands on a document.
 */
function pendingLine(state: GestureState): { from: MapPoint; to: MapPoint } | null {
  const from = state.gesture?.relationFrom ?? state.props.picking?.from ?? null;
  if (!from) return null;
  const start = drawnPosition(state.motion, from);
  if (!start) return null;
  const joinable = state.props.picking?.joinable;
  const target = [state.hovered, state.keyboardSlug].find((slug) => slug && slug !== from && (!joinable || joinable.has(slug)));
  const landed = target ? drawnPosition(state.motion, target) : null;
  if (landed) return { from: start, to: landed };
  if (state.reducedMotion || !state.pendingAt) return null;
  return { from: start, to: state.pendingAt };
}

function positionsOf(motion: NodeMotion): MapPosition[] {
  return finitePositions(motion.places);
}

/** What the floating tools cover at each edge, in screen pixels. */
function coveredOf(state: LiveState): CoveredEdges {
  const props = state.props;
  return { left: props.leftInsetPx ?? 0, top: props.topInsetPx ?? 0, right: props.rightInsetPx ?? 0, bottom: props.bottomInsetPx ?? 0 };
}

/** How far a document has come in on arrival: a unit first, then the rest (`arrival.ts`). */
function arrivalOf(state: LiveState & { props: OrganizationMapProps }, slug: string): number {
  if (state.arrival >= 1) return 1;
  const family = state.familyOf.get(slug);
  return family === slug ? unitsIn(state.arrival) : membersIn(state.arrival);
}

/** Each unit's caption words, from what the answer counts. */
function captionsOf(documents: readonly OrganizationMapDocument[], words: CaptionWords | undefined): Map<string, MapCaption> {
  const captions = new Map<string, MapCaption>();
  if (!words) return captions;
  for (const document of documents) {
    if (!document.unit) continue;
    const parts = captionParts(document.unit);
    captions.set(document.slug, {
      counts: parts.counts.map((part) => words.count(part.type, part.count)).join(' · '),
      total: parts.total > 0 ? words.total(parts.total) : '',
      signals: parts.signals.map((signal) => ({ kind: signal.kind, text: words.signal(signal.kind, signal.count) })),
    });
  }
  return captions;
}

/** The rooms of every mark and title where the documents are drawn now. */
function roomsOf(state: LiveState, canvas: HTMLCanvasElement) {
  const tokens = state.tokens!;
  const context = canvas.getContext('2d');
  return sceneRooms(state.props.documents, (slug) => drawnPosition(state.motion, slug), tokens, (document) =>
    context ? titleRoomWidth(context, tokens, document, state.textWidths) : 0,
  );
}

/**
 * Starts routing every line clear of the marks and titles where they stand now, a slice a frame
 * (`ROUTE_SLICE_MS`), each line keeping the route it had until its turn; relights the pools.
 * O(L · K · S · o) in all, spread over frames.
 */
function reroute(state: LiveState, canvas: HTMLCanvasElement): void {
  if (!state.tokens) return;
  const rooms = roomsOf(state, canvas);
  const kept = new Map<string, LineRoute>();
  state.lastLinks.forEach((link, index) => {
    const route = state.routes[index];
    if (route) kept.set(`${link.from}\n${link.says}\n${link.to}`, route);
  });
  const links = state.props.links;
  const start = links.map((link) => kept.get(`${link.from}\n${link.says}\n${link.to}`) ?? STRAIGHT_ROUTE);
  state.router = createLineRouter(links, (slug) => drawnPosition(state.motion, slug), rooms.marks, rooms.boxes, state.tokens.lineClear, start);
  state.routes = state.router.routes;
  state.lastLinks = links;
  state.routesStale = false;
  state.extent = sceneExtent(rooms);
  state.pools = scenePools(state.props.documents, rooms, state.hues);
}

/** The pools follow documents a drag moves; the lines keep their routes until the drag settles. O(n). */
function relightPools(state: LiveState, canvas: HTMLCanvasElement): void {
  if (!state.tokens || state.hues.size === 0) return;
  state.pools = scenePools(state.props.documents, roomsOf(state, canvas), state.hues);
}

/**
 * The camera fits everything once, on the first documents it can see; later documents move nothing.
 * Opening settles once from a little farther out, the units first (`arrival.ts`); reduced motion
 * shows the settled picture at once.
 */
function fitOnFirstData(state: LiveState): void {
  if (state.fitted || state.motion.places.size === 0 || state.viewport.width === 0) return;
  fitAll(state, true);
  state.fitted = true;
  if (state.reducedMotion) return;
  state.arrival = 0;
  state.camera = cameraAt({ ...state.target, tscale: state.target.tscale * ARRIVAL_ZOOM_FROM });
}

/** A fit never shows a name larger than its own size: a folder of one document leaves the rest of the ground empty. */
const FIT_SCALE_MAX = 1;

function fitAll(state: LiveState, instant: boolean): void {
  const tokens = state.tokens;
  if (!tokens) return;
  const bounds = state.extent ?? boundsOf(state.motion.places.values(), tokens.radius * 3);
  if (!bounds) return;
  const target = fitTarget(bounds, state.viewport, tokens.fitMarginPx, FIT_SCALE_MAX, coveredOf(state));
  state.scaleMin = target.tscale * tokens.zoomOutRatio;
  state.target = target;
  state.fit = target;
  state.angularFrequency = tokens.cameraAngfreqTransition;
  if (instant || state.reducedMotion) state.camera = cameraAt(target);
}

/** The ground took another size: a view nobody moved is fitted to it, and the document that is open stays in what is left. */
function keepInView(state: LiveState & { gesture: PointerGesture | null; neighbours: ReadonlyMap<string, ReadonlySet<string>> }, canvas: HTMLCanvasElement): void {
  if (state.fit !== null && state.target === state.fit) {
    // With the edge that moves, so that the map never lags behind it.
    fitAll(state, true);
    return;
  }
  const { selectedSlug } = state.props;
  if (selectedSlug) revealClearOfInset(state, canvas, [selectedSlug, ...(state.neighbours.get(selectedSlug) ?? [])]);
}

/** The camera on a unit: its hub and the documents whose home it is fitted into the free ground, never closer than a title's own size. */
function showUnit(state: LiveState, slug: string): void {
  const tokens = state.tokens;
  if (!tokens) return;
  const points: MapPoint[] = [];
  for (const document of state.props.documents) {
    if (document.slug !== slug && document.home !== slug) continue;
    const place = drawnPosition(state.motion, document.slug);
    if (place) points.push(place);
  }
  const bounds = boundsOf(points, tokens.hubRadiusTop * 4);
  if (!bounds) return;
  const target = fitTarget(bounds, state.viewport, tokens.fitMarginPx, Math.max(1, state.target.tscale), coveredOf(state));
  state.target = { ...target, tscale: Math.max(Math.min(target.tscale, 1), state.scaleMin) };
  const covered = coveredOf(state);
  state.target.tx = (bounds.minX + bounds.maxX) / 2 - (covered.left - covered.right) / 2 / state.target.tscale;
  state.target.ty = (bounds.minY + bounds.maxY) / 2 - (covered.top - covered.bottom) / 2 / state.target.tscale;
  state.angularFrequency = tokens.cameraAngfreqTransition;
  if (state.reducedMotion) state.camera = cameraAt(state.target);
}

function zoomAbout(state: LiveState & { loop: FrameLoop | null }, anchor: { x: number; y: number }, factor: number, angularFrequency?: number): void {
  const tokens = state.tokens;
  if (!tokens) return;
  state.target = zoomTargetAbout(state.target, state.viewport, anchor, factor, state.scaleMin, tokens.scaleMax);
  state.angularFrequency = angularFrequency ?? tokens.cameraAngfreqInteractive;
  if (state.reducedMotion) state.camera = cameraAt(state.target);
  state.loop?.wake();
}

/**
 * Documents or titles under the panel or the way card, or off the free ground, glide the camera so
 * all of them sit in the ground those leave (`revealTarget`): a selected document's and its
 * neighbours', or those on the answered ways. The first is centred when they cannot all fit.
 * Nothing moves when they are already there, nor while a hand moves the camera or a node.
 */
function revealClearOfInset(state: LiveState & { gesture: PointerGesture | null }, canvas: HTMLCanvasElement | null, slugs: readonly string[]): void {
  const tokens = state.tokens;
  if (!tokens || state.gesture !== null || state.viewport.width === 0 || slugs.length === 0 || !drawnPosition(state.motion, slugs[0])) return;
  const covered = coveredOf(state);
  const radiusOf = new Map(state.props.documents.map((document) => [document.slug, markRadius(document, tokens)]));
  const points: Array<MapPoint & { radiusPx: number }> = [];
  for (const each of slugs) {
    const place = drawnPosition(state.motion, each);
    if (place) points.push({ x: place.x, y: place.y, radiusPx: (radiusOf.get(each) ?? tokens.radius) * state.target.tscale });
  }
  const shown = new Set(slugs);
  for (const title of canvas ? roomsOf(state, canvas).boxes : []) {
    if (shown.has(title.owner)) points.push({ x: title.left, y: title.top, radiusPx: 0 }, { x: title.right, y: title.bottom, radiusPx: 0 });
  }
  const next = revealTarget(state.target, state.viewport, covered.right, tokens.fitMarginPx, points, state.scaleMin, covered.top, covered.left, covered.bottom);
  if (!next) return;
  state.target = next;
  state.angularFrequency = tokens.cameraAngfreqTransition;
  if (state.reducedMotion) state.camera = cameraAt(state.target);
}

/**
 * Ends the live gesture. An up commits: a drag drops its node, a pan glides, a press selects. A
 * cancel (`pointercancel`, lost capture, a second pointer) drops a dragged node where it is and
 * neither glides nor selects. Either way nothing stays held, so the loop can sleep.
 */
function finishGesture(state: GestureState, cancelled: boolean, timeStamp: number): void {
  const gesture = state.gesture;
  const tokens = state.tokens;
  if (!gesture || !tokens) return;
  if (gesture.relationFrom !== null) {
    finishRelationGesture(state, gesture, cancelled);
    return;
  }
  const transition = transitionPointerState(state.machine, { type: cancelled ? 'pointercancel' : 'pointerup' }, tokens.hysteresisPx);
  const wasDragging = state.machine.phase === 'dragging';
  state.machine = transition.next;
  state.gesture = null;
  if (gesture.draggingNode) {
    releaseNodeDrag(state.motion);
    state.props.onMoved(positionsOf(state.motion));
  } else if (wasDragging && !cancelled && !state.reducedMotion) {
    flick(state, gesture.history, timeStamp);
  }
  if (!cancelled) {
    const action = resolveClickAction(transition.commitClick, state.props.selectedSlug);
    if (action.type === 'select') state.props.onSelect(action.nodeId);
    else if (action.type === 'deselect') state.props.onSelect(null);
  }
  state.loop?.wake();
}

/**
 * Ends a drag from the ring. Let go on another document, it is the target; let go on the ground
 * after a drag, or cancelled, the pick-a-target state ends with nothing left behind. A press on the
 * ring that never moved stays in the state, as Draw relation does.
 */
function finishRelationGesture(state: GestureState, gesture: PointerGesture, cancelled: boolean): void {
  state.gesture = null;
  const from = gesture.relationFrom!;
  if (cancelled) {
    state.pendingAt = null;
    state.props.onPick?.(null);
  } else if (gesture.moved) {
    const at = state.pendingAt;
    const view = viewOf(state.camera);
    const target = at ? documentAt(at, state.props.documents, (slug) => drawnPosition(state.motion, slug), view.scale, state.tokens!) : null;
    if (target !== from) {
      if (target === null) state.pendingAt = null;
      state.props.onPick?.(target);
    }
  }
  state.loop?.wake();
}

function flick(state: LiveState, history: ReadonlyArray<{ x: number; y: number; t: number }>, releaseTime: number): void {
  const tokens = state.tokens!;
  const release = sampleReleaseVelocity({ history, releaseTime, windowMs: tokens.releaseWindowMs, minSpeedPxPerMs: tokens.flickMinSpeed });
  if (!release.isFlick) return;
  const scale = state.camera.scale.value;
  const x = projectFlickLanding({ velocityPxPerMs: release.vx, cameraPosition: state.camera.x.value, cameraScale: scale, timeConstantMs: MOMENTUM_TAU_MS });
  const y = projectFlickLanding({ velocityPxPerMs: release.vy, cameraPosition: state.camera.y.value, cameraScale: scale, timeConstantMs: MOMENTUM_TAU_MS });
  state.target = { ...state.target, tx: x.landingTarget, ty: y.landingTarget };
  state.camera = { ...state.camera, x: { value: state.camera.x.value, velocity: x.worldVelocity }, y: { value: state.camera.y.value, velocity: y.worldVelocity } };
  state.angularFrequency = 1000 / MOMENTUM_TAU_MS;
}
