import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { cn } from '@/shared/lib/cn';

/** How far one arrow key moves it. */
const STEP_PX = 16;

export interface ResizeEdgeProps {
  /** The side of its panel it stands on. The panel is positioned. */
  side: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  /** What a double press goes back to. */
  usual: number;
  label: string;
  hint: string;
  testId: string;
  /** While it is dragged, not yet held between `min` and `max`. */
  onWidth: (width: number) => void;
  onCommit: (width: number) => void;
}

/**
 * The edge of a panel that a person drags to widen it: a `separator` (window splitter), not a button, so assistive
 * technology gets its current, least and greatest width. It takes focus and moves by the arrows too, the same way as the hand.
 */
export function ResizeEdge({ side, width, min, max, usual, label, hint, testId, onWidth, onCommit }: ResizeEdgeProps) {
  const [isDragged, setIsDragged] = useState(false);
  /** From where the drag began: relative movement is what keeps the edge from jumping. */
  const drag = useRef<{ x: number; from: number; to: number | null } | null>(null);
  const widens = side === 'right' ? 1 : -1;

  const end = (event: PointerEvent<HTMLDivElement>) => {
    const dragged = drag.current;
    if (!dragged) return;
    drag.current = null;
    setIsDragged(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // A press that moved nothing keeps what was kept: a narrow window may show less of it.
    if (dragged.to !== null) onCommit(dragged.to);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? STEP_PX : event.key === 'ArrowLeft' ? -STEP_PX : 0;
    if (by === 0) return;
    event.preventDefault();
    onCommit(width + by * widens);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      data-testid={testId}
      data-dragging={isDragged}
      title={hint}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        drag.current = { x: event.clientX, from: width, to: null };
        setIsDragged(true);
        // A fast drag would otherwise leave the edge, and the panel stop following the hand.
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const by = event.clientX - drag.current.x;
        if (by === 0 && drag.current.to === null) return;
        drag.current.to = drag.current.from + by * widens;
        onWidth(drag.current.to);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onCommit(usual)}
      // Inside its panel's edge, whose `overflow-hidden` would cut an outer half; the focus outline is inset for the same reason.
      className={cn(
        'absolute top-0 z-10 h-full w-2 cursor-col-resize bg-transparent transition-colors after:absolute after:inset-y-0 after:w-px after:bg-transparent after:transition-colors hover:after:bg-[color:var(--color-indigo-a46)] focus-visible:after:bg-[color:var(--color-indigo-accent)] data-[dragging=true]:after:bg-[color:var(--color-indigo-accent)]',
        side === 'left' ? 'left-0 after:left-0' : 'right-0 after:right-0',
      )}
    />
  );
}
