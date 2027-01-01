import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';

import { clampToWindow } from '../model/kept-place';
import { MORU_BODY, hitBox, type MoruSize, type Point, type WindowSize } from '../model/body';
import { FACE, HELD_CELL, LIFTED, NOTICED, PRESSED, type FigureCell, type MoruReason } from '../model/figure-clips';
import type { MoruState } from '../model/shown-state';
import { createStrokes } from '../model/strokes';
import { MoruFace } from './MoruFace';
import { MoruSprite } from './MoruSprite';

const DRAG_AFTER_PX = 4;
const KEY_STEP = 8;
const KEY_STEP_FAR = 64;
const GRIP_BELOW_HEAD = 6;
const LABEL_BELOW_FEET = 6;
const LABEL_ROOM = 16;

export const DOT_FROM_FEET: Readonly<Record<MoruSize, Point>> = { 32: { x: 12, y: -19 }, 64: { x: 22, y: -29 }, 128: { x: 48, y: -56 } };
export const MORU_DOT_INK: Partial<Record<MoruState, string>> = {
  waiting: 'bg-[color:var(--color-status-warning)]',
  done: 'bg-[color:var(--color-indigo-accent)]',
  failed: 'bg-[color:var(--color-status-danger)]',
};

interface MoruFigureProps extends MoruReason {
  feet: Point;
  size: MoruSize;
  window: WindowSize;
  state: MoruState;
  stepKey: string | null;
  /** What a screen reader calls him: his name and what he is doing. */
  name: string;
  /** The word under him, or null. */
  label: string | null;
  restMoves: boolean;
  /** The arrow keys carry him until Enter or Escape. */
  isMoving: boolean;
  onMovingEnds: () => void;
  onPress: () => void;
  onPlace: (feet: Point) => void;
  onCarried: (carried: boolean) => void;
  onMenu: () => void;
  onNotice: (noticed: boolean, by: 'pointer' | 'focus') => void;
  /** The Tab key has come to him. */
  onReachedByKey: () => void;
}

/** The figure itself, and every hand on it: press, drag, menu and the arrow keys. */
export function MoruFigure({
  feet, size, window: view, state, stepKey, name, label, restMoves, isThankful, isProud, isMoving, onMovingEnds, onPress, onPlace, onCarried, onMenu, onNotice, onReachedByKey,
}: MoruFigureProps) {
  const [noticed, setNoticed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [carriedTo, setCarriedTo] = useState<Point | null>(null);
  const grip = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [strokes] = useState(createStrokes);
  const [laughs, setLaughs] = useState(0);
  const notice = (next: boolean, by: 'pointer' | 'focus') => {
    setNoticed(next);
    onNotice(next, by);
  };
  const letGo = () => {
    grip.current = null;
    setPressed(false);
    setCarriedTo(null);
    onCarried(false);
  };

  // WebKit leaves the focus where it was on a press, so the key is heard on the window.
  useEscapeLayer({ open: carriedTo !== null && !isMoving, onEscape: letGo });

  const pointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || event.ctrlKey) return;
    dragged.current = false;
    strokes.end();
    grip.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    // From the press on: a quick hand has left him by its first move.
    event.currentTarget.setPointerCapture(event.pointerId);
    setPressed(true);
  };
  const pointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const held = grip.current;
    if (!held && event.buttons === 0 && strokes.areOver(event.clientX, event.timeStamp)) setLaughs((count) => count + 1);
    if (!held || held.pointer !== event.pointerId) return;
    if (!dragged.current) {
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) <= DRAG_AFTER_PX) return;
      dragged.current = true;
      onNotice(false, 'pointer');
      onCarried(true);
    }
    setCarriedTo(clampToWindow({ x: event.clientX, y: event.clientY + MORU_BODY[size].height - GRIP_BELOW_HEAD }, size, view));
  };
  const pointerUp = () => {
    if (carriedTo && grip.current) onPlace(carriedTo);
    letGo();
  };
  const click = () => {
    // The click a drag ends in, or one after Escape took him back, opens nothing.
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (isMoving) return;
    onPress();
  };

  const keyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (isImeComposing(event)) return;
    const take = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      take();
      onMenu();
      return;
    }
    if (!isMoving) return;
    const step = event.shiftKey ? KEY_STEP_FAR : KEY_STEP;
    const from = carriedTo ?? feet;
    const steps: Partial<Record<string, Point>> = {
      ArrowLeft: { x: from.x - step, y: from.y },
      ArrowRight: { x: from.x + step, y: from.y },
      ArrowUp: { x: from.x, y: from.y - step },
      ArrowDown: { x: from.x, y: from.y + step },
    };
    const next = steps[event.key];
    if (next) {
      take();
      setCarriedTo(clampToWindow(next, size, view));
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      take();
      if (event.key === 'Enter' && carriedTo) onPlace(carriedTo);
      setCarriedTo(null);
      onMovingEnds();
    }
  };

  const isCarried = carriedTo !== null || isMoving;
  const at = carriedTo ?? feet;
  const held: FigureCell | null = isCarried ? LIFTED : pressed ? PRESSED : noticed && state === 'resting' ? NOTICED : null;
  const lifts = size === 32 && noticed && !isCarried && !pressed;
  const hit = hitBox(at, size);
  const cellCorner = (point: Point) => ({ left: point.x - MORU_BODY[size].feet.x, top: point.y - MORU_BODY[size].feet.y });
  const dot = MORU_DOT_INK[state];
  const fromFeet = DOT_FROM_FEET[size];

  return (
    <>
      {carriedTo ? (
        <span aria-hidden data-testid="moru-ghost" data-over-page="" style={cellCorner(feet)} className="pointer-events-none fixed z-20 opacity-28">
          {size === 32 ? <MoruFace face="portrait" /> : <MoruSprite size={size} state="resting" stepKey={null} held={HELD_CELL.resting} restMoves={false} />}
        </span>
      ) : null}
      {label !== null && !carriedTo ? (
        <span
          aria-hidden
          data-testid="moru-label"
          data-over-page=""
          style={{ left: feet.x, top: Math.min(feet.y + LABEL_BELOW_FEET, view.height - LABEL_ROOM) }}
          className={cn(
            'pointer-events-none fixed z-20 w-max -translate-x-1/2 text-center text-[length:var(--app-nav-rail-label-size)] leading-caption',
            noticed ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]',
          )}
        >
          {label}
        </span>
      ) : null}
      <span aria-hidden data-testid="moru-figure" data-over-page="" data-moru-state={state} style={cellCorner(at)} className={cn('pointer-events-none fixed z-20', lifts && '-translate-y-px')}>
        {size === 32 ? <MoruFace face={FACE[state]} /> : <MoruSprite size={size} state={state} stepKey={stepKey} held={held} restMoves={restMoves} laughs={laughs} isThankful={isThankful} isProud={isProud} />}
      </span>
      {dot && !isCarried ? (
        <span
          aria-hidden
          data-testid="moru-dot"
          data-over-page=""
          style={{ left: at.x + fromFeet.x - 4, top: at.y + fromFeet.y - 4 }}
          className={cn('pointer-events-none fixed z-20 size-2 rounded-full ring-2 ring-[color:var(--color-canvas)]', dot)}
        />
      ) : null}
      <button
        type="button"
        data-testid="moru"
        data-moru-own=""
        data-over-page=""
        data-toast-wall="bottom"
        data-topology-camera-obstacle="none"
        aria-label={name}
        aria-expanded={false}
        aria-controls={VAULT_AGENT_PANEL_ID}
        aria-keyshortcuts="Meta+J"
        style={{ left: hit.left, top: hit.top, width: hit.right - hit.left, height: hit.bottom - hit.top }}
        className={cn(
          'fixed z-20 touch-none rounded-chip select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]',
          isCarried && 'cursor-grabbing',
        )}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          // No click follows, so the next one is a press.
          dragged.current = false;
          letGo();
        }}
        // React tells of no enter where he comes to stand under a pointer whose last element has gone.
        onPointerOver={() => notice(true, 'pointer')}
        onPointerLeave={() => {
          notice(false, 'pointer');
          strokes.end();
          if (!dragged.current) setPressed(false);
        }}
        onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) notice(true, 'focus'); }}
        onBlur={() => {
          notice(false, 'focus');
          if (isMoving) {
            setCarriedTo(null);
            onMovingEnds();
          }
        }}
        onClick={click}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu();
        }}
        onKeyDown={keyDown}
        onKeyUp={(event) => { if (event.key === 'Tab') onReachedByKey(); }}
      />
    </>
  );
}
