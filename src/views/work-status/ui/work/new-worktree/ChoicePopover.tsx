import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { Surface } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** It clears the foot of the box that its chip stands in. */
const GAP = 14;
const WINDOW_EDGE = 16;
const FIRST_CONTROLS = ['[data-first]', '[role=radio][tabindex="0"]', 'input, button, a'];

interface Place {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

/** A window holds its own popover, as what lies outside it is behind its scrim; the window moves in, so what hangs from it is placed from its corner. */
const windowAround = (trigger: HTMLElement) => trigger.closest<HTMLElement>('[role=dialog]');

function placeUnder(trigger: HTMLElement, wanted: number): Place {
  const { left, top, width } = placeAnchoredPopover({
    trigger: trigger.getBoundingClientRect(),
    boundary: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    width: wanted,
    inset: WINDOW_EDGE,
    gap: GAP,
  });
  const around = windowAround(trigger);
  const corner = around?.getBoundingClientRect();
  return {
    left: left - (corner ? corner.left + around!.clientLeft : 0),
    top: top - (corner ? corner.top + around!.clientTop : 0),
    width,
    maxHeight: window.innerHeight - top - WINDOW_EDGE,
  };
}

export interface ChoicePopoverProps {
  /** What is chosen here. */
  label: string;
  icon: ReactNode;
  /** The choice that holds. */
  says: ReactNode;
  title?: string;
  testId: string;
  width: number;
  isLocked: boolean;
  /** A press outside closes it as well; `close` is for a choice that ends it. */
  children: (close: () => void, maxHeight: number) => ReactNode;
}

/** One choice of a new task, as a chip that says what holds and opens the rest. */
export function ChoicePopover({ label, icon, says, title, testId, width, isLocked, children }: ChoicePopoverProps) {
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway: true });
  const [place, setPlace] = useState<Place | null>(null);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const takeSurface = useCallback((element: HTMLElement | null) => {
    surfaceRef.current = element;
    setSurface(element);
  }, [surfaceRef]);
  // It mounts a frame after the press.
  useEffect(() => {
    for (const kind of FIRST_CONTROLS) {
      const control = surface?.querySelector<HTMLElement>(kind);
      if (control) return control.focus({ preventScroll: true });
    }
  }, [surface]);
  const close = useCallback(() => setOpen(false), [setOpen]);
  return (
    <div ref={ref} className="min-w-0 flex-none">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={title ? `${label}: ${title}` : undefined}
        title={title}
        data-testid={testId}
        disabled={isLocked}
        onClick={({ currentTarget }) => {
          if (!open) {
            setPlace(placeUnder(currentTarget, width));
            setHost(windowAround(currentTarget));
          }
          setOpen(!open);
        }}
        className={controlClass({ shape: 'chip', size: 'md', scope: 'app', tone: 'strong', hoverSurface: 'lift', active: false, className: cn('max-w-full border-transparent', open && 'bg-[color:var(--color-overlay-3)]') })}
      >
        {icon}
        <span className="flex min-w-0 items-center gap-1.5 truncate">{says}</span>
        <ChevronDown size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      </button>
      {place === null ? null : createPortal(
        // eslint-disable-next-line no-restricted-syntax -- no Dialog: it hangs from its chip and leaves the page behind it in use
        <Surface ref={takeSurface} open={open} origin="top left" role="dialog" aria-label={label} data-testid={`${testId}-options`} {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'z-40', host ? 'absolute' : 'fixed')} style={{ left: place.left, top: place.top, width: place.width }}>
          {children(close, place.maxHeight)}
        </Surface>,
        host ?? document.body,
      )}
    </div>
  );
}
