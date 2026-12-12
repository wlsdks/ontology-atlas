import { setDownKeyframes, type SetDownFigure } from '@/shared/motion/set-down';

import recorded from './door-pieces.json';
import { type Door, doorBeforeSrc, doorPictureSrc } from './gateway-screens';

/** A rect in CSS pixels of a door picture's 630×489 crop. */
interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * One piece a door plays (`scripts/download/gateway-capture/door-states.mjs` plans them from the
 * app's own geometry): it reads `from` one state's picture at `src` and stands at `at` in the after
 * picture, starting `move` pixels above it.
 */
export interface DoorPiece {
  kind: 'band' | 'insert' | 'swap' | 'cover' | 'figure' | 'wipe' | 'fade';
  from: 'before' | 'after' | 'plate';
  src: CropRect;
  at: CropRect;
  move: number;
  leaves?: boolean;
  scale?: SetDownFigure;
  toward?: 'up' | 'down';
}

export interface DoorMotion {
  door: Door;
  before: string;
  insert: 'unroll' | 'fade';
  figuresAt: 'event' | 'answer';
  plate: (CropRect & { ink: string }) | null;
  pieces: DoorPiece[];
}

const DOOR_CROP = { width: 630, height: 489 } as const;

/** The pieces of a door's picture in this locale, or none when no before state was shot for it. */
export function doorMotionFor(door: Door, locale: string): DoorMotion | null {
  const file = doorPictureSrc(door, locale).replace(/^\/gateway\//, '').replace(/\.webp$/, '');
  const entry = (recorded as Record<string, Omit<DoorMotion, 'before'>>)[file];
  return entry ? { ...entry, before: doorBeforeSrc(door, locale) } : null;
}

/** The `--motion-*` steps in milliseconds and the two easings, read from the page's tokens. */
export interface MotionSteps {
  fast: number;
  base: number;
  settle: number;
  slow: number;
  choreography: number;
  ease: string;
  place: string;
}

/** One animation of one layer: `target` is the before picture, the plate, the cue, or a piece's index. */
interface DoorTrack {
  target: 'before' | 'plate' | 'cue' | number;
  keyframes: Keyframe[];
  delay: number;
  duration: number;
  easing: string;
}

/**
 * When a door's beats fall, from the moment it starts: the cue enters after one choreography step,
 * the app answers (`event`) once the cue has settled, and what the answer brings (`answer`) one fast
 * step later. The doors play in turn, FDE two choreography steps after Codebase.
 */
export function doorBeats(steps: MotionSteps) {
  const cue = steps.choreography;
  const event = cue + steps.base + steps.slow;
  return { cue, event, answer: event + steps.fast, fdeOffset: steps.choreography * 2 };
}

/** The doors' order: Codebase plays when it comes into view, FDE no sooner than its offset after. */
export interface DoorSequence {
  /** How long the door starting at `nowMs` waits before its timeline begins. */
  delayFor(door: Door, nowMs: number, steps: MotionSteps): number;
}

export function createDoorSequence(): DoorSequence {
  let codeStartMs: number | null = null;
  return {
    delayFor(door, nowMs, steps) {
      if (door === 'code') {
        codeStartMs = nowMs;
        return 0;
      }
      return Math.max(0, (codeStartMs ?? nowMs) + doorBeats(steps).fdeOffset - nowMs);
    },
  };
}

const percentOf = (part: number, whole: number) => `${(part / whole) * 100}%`;
const rise = (piece: DoorPiece) => `translateY(${percentOf(-piece.move, piece.at.h)})`;

/** Every animation one door plays, in its own time; the last one's end is the door's end. */
export function doorTracks(motion: DoorMotion, steps: MotionSteps): DoorTrack[] {
  const { cue, event, answer } = doorBeats(steps);
  const figuresAt = motion.figuresAt === 'event' ? event : answer;
  const hold = (target: DoorTrack['target'], from: number, to: number, until: number): DoorTrack => ({
    target,
    keyframes: [{ opacity: from }, { opacity: to }],
    delay: 0,
    duration: until,
    easing: 'step-end',
  });
  const tracks: DoorTrack[] = [
    {
      target: 'cue',
      keyframes: [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      delay: cue,
      duration: steps.base,
      easing: steps.ease,
    },
    hold('before', 1, 0, event),
  ];
  if (motion.plate) tracks.push(hold('plate', 0, 1, event));

  motion.pieces.forEach((piece, index) => {
    const ride = (): DoorTrack => ({
      target: index,
      keyframes: [{ transform: rise(piece) }, { transform: 'translateY(0)' }],
      delay: event,
      duration: steps.base,
      easing: steps.ease,
    });
    const fade = (from: number, to: number): DoorTrack => ({
      target: index,
      keyframes: [{ opacity: from }, { opacity: to }],
      delay: answer,
      duration: steps.fast,
      easing: steps.ease,
    });
    switch (piece.kind) {
      case 'band':
        tracks.push(ride());
        break;
      case 'insert':
        tracks.push(
          motion.insert === 'unroll'
            ? { target: index, keyframes: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }], delay: answer, duration: steps.base, easing: steps.ease }
            : fade(0, 1),
        );
        break;
      case 'swap':
        if (piece.move) tracks.push(ride());
        tracks.push(piece.leaves ? fade(1, 0) : fade(0, 1));
        break;
      case 'fade':
        tracks.push(fade(1, 0));
        break;
      case 'cover':
        tracks.push(hold(index, 1, 0, figuresAt + steps.settle));
        break;
      case 'figure':
        tracks.push({ target: index, keyframes: setDownKeyframes(piece.scale ?? 'mark'), delay: figuresAt, duration: steps.settle, easing: steps.place });
        break;
      case 'wipe':
        tracks.push({
          target: index,
          keyframes: [{ clipPath: 'inset(0 0 0% 0)' }, { clipPath: piece.toward === 'up' ? 'inset(0 0 100% 0)' : 'inset(100% 0 0 0)' }],
          delay: event,
          duration: steps.slow,
          easing: steps.ease,
        });
        break;
    }
  });
  return tracks;
}

/** When a door's last animation ends, in its own time. */
export function doorEnd(tracks: readonly DoorTrack[]): number {
  return Math.max(...tracks.map((track) => track.delay + track.duration));
}

/** The CSS that shows `src` of a 630×489 picture inside a box of `src`'s size. */
export function pieceBackground(src: CropRect, image: string) {
  const position = (offset: number, size: number, whole: number) => (size >= whole ? '0%' : percentOf(offset, whole - size));
  return {
    backgroundImage: `url(${image})`,
    backgroundSize: `${percentOf(DOOR_CROP.width, src.w)} ${percentOf(DOOR_CROP.height, src.h)}`,
    backgroundPosition: `${position(src.x, src.w, DOOR_CROP.width)} ${position(src.y, src.h, DOOR_CROP.height)}`,
  };
}

/** Where a piece stands in the picture, as shares of the crop. */
export function pieceBox(at: CropRect) {
  return {
    left: percentOf(at.x, DOOR_CROP.width),
    top: percentOf(at.y, DOOR_CROP.height),
    width: percentOf(at.w, DOOR_CROP.width),
    height: percentOf(at.h, DOOR_CROP.height),
  };
}
