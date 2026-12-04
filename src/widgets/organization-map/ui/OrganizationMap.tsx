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

import { createFrameLoop, type FrameLoop } from '../model/frame-loop';
import { documentAt } from '../model/hit-test';
import {
  boundsOf,
  cameraAt,
  cameraAtRest,
  fitTarget,
  screenToWorld,
  viewOf,
  worldToScreen,
  zoomTargetAbout,
  type Viewport,
} from '../model/map-camera';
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
import type { MapPosition, OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { finitePositions, placeDocuments, placementChanged } from '../model/placement';
import { forgetRemovedEmphasis, litSet, stepEmphasis, stubAngles } from '../model/map-focus';
import { paintOrganizationMap } from './paint-organization-map';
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
  /** Screen pixels at the right a panel covers while a document is selected; a selection pans clear of them. */
  rightInsetPx?: number;
  /** The zoom buttons' hold on the camera: the same moves as `0`, `+` and `-` on the canvas. */
  controlsRef?: Ref<OrganizationMapControls>;
}

export interface OrganizationMapControls {
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Focus a document's button in the list, or the canvas when it is no longer drawn. */
  focusDocument: (slug: string | null) => void;
}

/** The camera's glide after a flick: the spring's ω is 1/τ, so the glide is one exponential, as a scroll view's. */
const MOMENTUM_TAU_MS = MOTION.base.duration * 1000;
const DRAG_HISTORY_MS = 120;

interface PointerGesture {
  pointerId: number;
  down: { x: number; y: number };
  grabbed: string | null;
  grabOffset: WorldOffset | null;
  cameraAtDown: { x: number; y: number };
  history: Array<{ x: number; y: number; t: number }>;
  draggingNode: boolean;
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
    motion: createNodeMotion(new Map()) as NodeMotion,
    neighbours: new Map<string, Set<string>>(),
    degree: new Map<string, number>(),
    stubAngle: new Map<string, number>(),
    emphasis: new Map<string, number>(),
    hovered: null as string | null,
    machine: INITIAL_POINTER_MACHINE_STATE as PointerMachineState,
    gesture: null as PointerGesture | null,
    pinchWheel: createPinchWheelStream(),
    loop: null as FrameLoop | null,
    textWidths: new Map<string, number>(),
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
      if (stepNodeMotion(state.motion, dt, state.reducedMotion, tokens.motion, degreeOf)) moving = true;
      const lit = litSet(state.props.selectedSlug, state.neighbours, state.motion.places);
      if (stepEmphasis(state.emphasis, state.props.documents, lit, tokens.recedeAlpha, dt, state.reducedMotion)) moving = true;
      paint();
      return moving;
    };
    const paint = () => {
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
        emphasisOf: (slug) => state.emphasis.get(slug) ?? 1,
        selectedSlug: state.props.selectedSlug,
        hoveredSlug: state.hovered,
        keyboardSlug: state.keyboardSlug,
        stubAngleOf: (slug) => state.stubAngle.get(slug) ?? -Math.PI / 4,
        tokens: state.tokens!,
        relationLabel: state.props.relationLabel,
        typeLabel: state.props.typeLabel,
        textWidths: state.textWidths,
      });
    };
    const loop = createFrameLoop(frame, {
      request: (callback) => window.requestAnimationFrame(callback),
      cancel: (handle) => window.cancelAnimationFrame(handle),
    });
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
    };
    const resize = () => {
      const rect = container.getBoundingClientRect();
      state.viewport = { width: rect.width, height: rect.height };
      state.dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * state.dpr));
      canvas.height = Math.max(1, Math.round(rect.height * state.dpr));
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
    state.neighbours = neighbourMap(links);
    state.degree = new Map(documents.map((document) => [document.slug, document.degree]));
    state.stubAngle = stubAngles(documents, placed, state.neighbours);
    fitOnFirstData(state);
    if (placementChanged(before, placed)) state.props.onMoved(positionsOf(state.motion));
    state.loop?.wake();
  }, [documents, links]);

  useEffect(() => {
    live.current.loop?.wake();
  }, [keyboardSlug, reducedMotion]);

  useEffect(() => {
    const state = live.current;
    if (selectedSlug) revealClearOfInset(state, selectedSlug, props.rightInsetPx ?? 0);
    state.loop?.wake();
  }, [selectedSlug, props.rightInsetPx]);

  const pointFrom = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = live.current;
    if (!state.tokens) return;
    // A second pointer, or a press after an up that never came, ends the live gesture as a cancel:
    // a node drag left held would pin its node and keep the loop awake at rest.
    if (state.gesture) finishGesture(state, true, event.timeStamp);
    if (event.button !== 0) return;
    delete event.currentTarget.dataset.keyboardFocus;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const point = pointFrom(event);
    const view = viewOf(state.camera);
    const world = screenToWorld(view, state.viewport, point);
    const hit = documentAt(world, state.props.documents, (slug) => drawnPosition(state.motion, slug), view.scale, { ...state.tokens });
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
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = live.current;
    if (!state.tokens) return;
    const point = pointFrom(event);
    const gesture = state.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      const view = viewOf(state.camera);
      const hovered = documentAt(screenToWorld(view, state.viewport, point), state.props.documents, (slug) => drawnPosition(state.motion, slug), view.scale, state.tokens);
      if (hovered !== state.hovered) {
        state.hovered = hovered;
        event.currentTarget.style.cursor = hovered ? 'pointer' : '';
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
        onPointerUp={(event) => endGesture(event, false)}
        onPointerCancel={(event) => endGesture(event, true)}
        onLostPointerCapture={(event) => endGesture(event, true)}
        onPointerLeave={() => {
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
              onClick={() => props.onSelect(document.slug, 'keyboard')}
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
  tokens: OrganizationMapTokens | null;
  viewport: Viewport;
  camera: CameraAxes;
  target: CameraTarget;
  angularFrequency: number;
  scaleMin: number;
  fitted: boolean;
  motion: NodeMotion;
  reducedMotion: boolean;
};

type GestureState = LiveState & {
  props: OrganizationMapProps;
  machine: PointerMachineState;
  gesture: PointerGesture | null;
  loop: FrameLoop | null;
};

function positionsOf(motion: NodeMotion): MapPosition[] {
  return finitePositions(motion.places);
}

/** The camera fits everything once, on the first documents it can see; later documents move nothing. */
function fitOnFirstData(state: LiveState): void {
  if (state.fitted || state.motion.places.size === 0 || state.viewport.width === 0) return;
  fitAll(state, true);
  state.fitted = true;
}

function fitAll(state: LiveState, instant: boolean): void {
  const tokens = state.tokens;
  if (!tokens) return;
  const bounds = boundsOf(state.motion.places.values(), tokens.radius * 3);
  if (!bounds) return;
  const target = fitTarget(bounds, state.viewport, tokens.fitMarginPx, tokens.scaleMax);
  state.scaleMin = target.tscale * tokens.zoomOutRatio;
  state.target = target;
  state.angularFrequency = tokens.cameraAngfreqTransition;
  if (instant || state.reducedMotion) state.camera = cameraAt(target);
}

function zoomAbout(state: LiveState & { loop: FrameLoop | null }, anchor: { x: number; y: number }, factor: number, angularFrequency?: number): void {
  const tokens = state.tokens;
  if (!tokens) return;
  state.target = zoomTargetAbout(state.target, state.viewport, anchor, factor, state.scaleMin, tokens.scaleMax);
  state.angularFrequency = angularFrequency ?? tokens.cameraAngfreqInteractive;
  if (state.reducedMotion) state.camera = cameraAt(state.target);
  state.loop?.wake();
}

/** A selected document under the panel, or off screen, pans to the middle of what the panel leaves free. */
function revealClearOfInset(state: LiveState, slug: string, insetPx: number): void {
  const place = drawnPosition(state.motion, slug);
  const tokens = state.tokens;
  if (!place || !tokens || state.viewport.width === 0) return;
  const view = { x: state.target.tx, y: state.target.ty, scale: state.target.tscale };
  const at = worldToScreen(view, state.viewport, place);
  const freeRight = state.viewport.width - insetPx;
  const margin = tokens.fitMarginPx;
  if (at.x >= margin && at.x <= freeRight - margin && at.y >= margin && at.y <= state.viewport.height - margin) return;
  const dx = (at.x - freeRight / 2) / view.scale;
  const dy = at.y < margin || at.y > state.viewport.height - margin ? (at.y - state.viewport.height / 2) / view.scale : 0;
  state.target = { ...state.target, tx: state.target.tx + dx, ty: state.target.ty + dy };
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
