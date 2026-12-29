import { useRef, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';

import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';
import { cn } from '@/shared/lib/cn';

import type { MoruState } from '../model/shown-state';
import { DOT_FROM_FEET, MORU_DOT_INK } from '../ui/MoruFigure';
import { LEDGE_DOOR, LEDGE_FEET, LEDGE_SIZE } from './ledge-place';

/** As far as a hand slips in a press; he may have walked on under it by then. */
const PRESS_SLIPS_PX = 24;
const DOT = DOT_FROM_FEET[LEDGE_SIZE];

interface MoruLedgeDoorProps {
  door: HTMLElement;
  state: MoruState;
  name: string;
  onPress: () => void;
  onMenu: () => void;
  onNotice: (noticed: boolean, by: 'pointer' | 'focus') => void;
  onReachedByKey: () => void;
}

/** The button over a Moru whom a page draws. It goes where he goes, so a press counts where it began. */
export function MoruLedgeDoor({ door, state, name, onPress, onMenu, onNotice, onReachedByKey }: MoruLedgeDoorProps) {
  const held = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const wasPressed = useRef(false);
  const dot = MORU_DOT_INK[state];
  const pointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    wasPressed.current = false;
    if (event.button !== 0 || event.ctrlKey) return;
    held.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const from = held.current;
    held.current = null;
    if (from?.pointer !== event.pointerId) return;
    wasPressed.current = true;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) <= PRESS_SLIPS_PX) onPress();
  };
  return createPortal(
    <>
      {dot ? (
        <span
          aria-hidden
          data-testid="moru-dot"
          style={{ left: LEDGE_FEET.x + DOT.x - 4, top: LEDGE_FEET.y + DOT.y - 4 }}
          className={cn('pointer-events-none absolute size-2 rounded-full ring-2 ring-[color:var(--color-canvas)]', dot)}
        />
      ) : null}
      <button
        type="button"
        data-testid="moru"
        data-moru-own=""
        aria-label={name}
        aria-expanded={false}
        aria-controls={VAULT_AGENT_PANEL_ID}
        aria-keyshortcuts="Meta+J"
        style={LEDGE_DOOR}
        className="pointer-events-auto absolute touch-none rounded-chip select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]"
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={() => { held.current = null; }}
        onPointerEnter={() => onNotice(true, 'pointer')}
        onPointerLeave={() => onNotice(false, 'pointer')}
        onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) onNotice(true, 'focus'); }}
        onBlur={() => onNotice(false, 'focus')}
        onClick={() => {
          // The click a press by hand ends in; a key and a screen reader send theirs alone.
          if (wasPressed.current) wasPressed.current = false;
          else onPress();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu();
        }}
        onKeyDown={(event) => {
          wasPressed.current = false;
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
          event.preventDefault();
          event.stopPropagation();
          onMenu();
        }}
        onKeyUp={(event) => { if (event.key === 'Tab') onReachedByKey(); }}
      />
    </>,
    door,
  );
}
