import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Waypoints } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { createPortal } from 'react-dom';

import { cn } from '@/shared/lib/cn';
import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { CloseButton, Surface } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { PlaceList } from './PlaceList';
import type { StartPlace } from '../../../model/work/start-place';
import { useStartPlaces } from './use-start-places';

export interface PlaceChoiceProps {
  /** Any folder of the repository the task starts in: the form's `place`. */
  project: string;
  value: StartPlace | null;
  onChange: (place: StartPlace | null) => void;
}

const LIST_WIDTH = 360;
const GAP = 6;
const WINDOW_EDGE = 16;

interface Spot {
  /** Opened again while it still leaves, the list begins anew. */
  opening: number;
  /** The window the choice stands in, which holds the list as well; what lies outside it is behind its scrim. */
  host: HTMLElement | null;
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

function spotUnder(button: HTMLElement, opening: number): Spot {
  const { left, top, width } = placeAnchoredPopover({
    trigger: button.getBoundingClientRect(),
    boundary: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    width: LIST_WIDTH,
    inset: WINDOW_EDGE,
    gap: GAP,
  });
  const host = button.closest<HTMLElement>('[role=dialog]');
  const corner = host?.getBoundingClientRect();
  return {
    opening,
    host,
    left: left - (corner ? corner.left + host!.clientLeft : 0),
    top: top - (corner ? corner.top + host!.clientTop : 0),
    width,
    maxHeight: window.innerHeight - top - WINDOW_EDGE,
  };
}

/** The place of the project's map that the task is to change. Nothing stands here for a project without a map. */
export function PlaceChoice({ project, value, onChange }: PlaceChoiceProps) {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  const [attempt, setAttempt] = useState(0);
  const places = useStartPlaces(project, attempt);
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway: true });
  const button = useRef<HTMLButtonElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const listId = useId();
  const isGone = value !== null && places.is === 'read' && places.places.every(({ slug }) => slug !== value.slug);
  useEffect(() => {
    if (isGone) onChange(null);
  }, [isGone, onChange]);

  if (places.is === 'none' && value === null) return null;
  const press = () => {
    if (!open) setSpot((last) => spotUnder(button.current!, (last?.opening ?? 0) + 1));
    setOpen(!open);
  };
  const pick = (place: StartPlace) => {
    onChange(place);
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={ref} className="flex h-(--control-h-md) min-w-0 items-center">
      <button
        ref={button}
        type="button"
        data-testid="start-place"
        title={value?.folder}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={value ? t('chosen', { place: value.title }) : undefined}
        onClick={press}
        className={controlClass({ shape: 'chip', size: 'md', scope: 'app', tone: 'strong', hoverSurface: 'lift', active: false, className: cn('min-w-0 border-transparent', open && 'bg-[color:var(--color-overlay-3)]') })}
      >
        <Waypoints size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
        <span className="min-w-0 truncate">{value?.title ?? t('choose')}</span>
        <ChevronDown size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      </button>
      {value ? (
        <CloseButton
          label={t('clear', { place: value.title })}
          title={t('clearShort')}
          data-testid="start-place-clear"
          className="flex-none"
          onClick={() => {
            onChange(null);
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
      {spot === null ? null : createPortal(
        <Surface
          ref={surfaceRef}
          open={open}
          origin="top left"
          data-testid="start-place-list"
          {...transientSurface('anchored')}
          className={cn(menuSurface('raised'), 'z-40 flex flex-col p-1.5', spot.host ? 'absolute' : 'fixed')}
          style={{ left: spot.left, top: spot.top, width: spot.width, maxHeight: spot.maxHeight }}
        >
          <PlaceList key={spot.opening} id={listId} places={places.is === 'read' ? places.places : null} chosen={value?.slug ?? null} onPick={pick} onAgain={() => setAttempt((last) => last + 1)} />
        </Surface>,
        spot.host ?? document.body,
      )}
    </div>
  );
}
