import type { CSSProperties, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { type DoorPiece, type DoorSequence, doorMotionFor, pieceBackground, pieceBox } from '../../model/door-motion';
import { type Door, DOOR_PICTURE_PIXELS, doorPictureSrc } from '../../model/gateway-screens';
import { useDoorPlayback } from './use-door-playback';

/** Stacking of the pieces: what they cover lies under what covers it. */
const LAYER_ORDER: Record<DoorPiece['kind'], number> = { insert: 2, band: 3, fade: 3, wipe: 4, swap: 5, cover: 6, figure: 7 };
const BEFORE_LAYER = 8;

interface DoorFigureProps {
  door: Door;
  locale: string;
  sequence: DoorSequence;
  cue: ReactNode;
  alt: string;
  caption: string;
  replayLabel: string;
}

/**
 * A door's picture, its cue above it and its caption. The prerendered picture is the after state; where
 * scripts run and motion is allowed, the before state covers it until the door plays: the cue enters,
 * then the app's change happens in place, piece by piece, and the after picture is left alone again.
 */
export function DoorFigure({ door, locale, sequence, cue, alt, caption, replayLabel }: DoorFigureProps) {
  const motion = doorMotionFor(door, locale);
  const { figureRef, phase, replay, canReplay } = useDoorPlayback(motion, sequence);
  const after = doorPictureSrc(door, locale);

  return (
    <figure ref={figureRef} className="gateway-door-figure" data-door-motion={phase} data-testid={`gateway-door-${door}-figure`}>
      <div className="flex min-h-7 min-w-0 items-center justify-between gap-3">
        <p data-door-layer="cue" className="door-cue min-w-0 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
          {cue}
        </p>
        {canReplay ? (
          <button
            type="button"
            data-testid={`gateway-door-${door}-replay`}
            onClick={replay}
            className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'touch-hit-expand shrink-0 gap-1.5' })}
          >
            <RotateCcw size={ICON_SIZE.sm} aria-hidden />
            <span>{replayLabel}</span>
          </button>
        ) : null}
      </div>
      <div className="gateway-door-picture relative mt-2 overflow-hidden rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-canvas)]">
        <img
          src={after}
          width={DOOR_PICTURE_PIXELS.width / 2}
          height={DOOR_PICTURE_PIXELS.height / 2}
          alt={alt}
          decoding="async"
          fetchPriority="high"
        />
        {motion ? (
          <div aria-hidden className="door-motion-layers">
            {motion.plate ? (
              <div data-door-layer="plate" className="door-motion-piece" style={{ ...pieceBox(motion.plate), zIndex: 1, background: motion.plate.ink }} />
            ) : null}
            {motion.pieces.map((piece, index) => (
              <div
                key={index}
                data-door-layer={index}
                data-door-piece={piece.kind}
                className="door-motion-piece"
                style={pieceStyle(piece, piece.from === 'before' ? motion.before : after, motion.plate?.ink)}
              />
            ))}
            <img
              data-door-layer="before"
              src={motion.before}
              alt=""
              className="door-motion-before"
              style={{ zIndex: BEFORE_LAYER }}
              decoding="async"
              fetchPriority="high"
            />
          </div>
        ) : null}
      </div>
      <figcaption className="mt-3 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-tertiary)]">
        {caption}
      </figcaption>
    </figure>
  );
}

function pieceStyle(piece: DoorPiece, image: string, plateInk: string | undefined): CSSProperties {
  const ground = piece.from === 'plate' ? { background: plateInk } : pieceBackground(piece.src, image);
  return { ...pieceBox(piece.at), ...ground, zIndex: LAYER_ORDER[piece.kind] };
}
