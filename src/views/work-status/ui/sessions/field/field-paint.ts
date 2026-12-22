import type { SessionHue } from '../../../model/monitor-view';
import { sessionColour } from '../../bar/session-colour';
import { UNOWNED_COLOUR } from '../list-layout';
import { dotRadius, LIGHT_RADIUS, lightSize, RING_RADIUS, type FieldGeometry } from './field-geometry';
import { glowAt, type Risen } from './field-glow';
import type { Mark, MarkPart } from './field-marks';

/** A canvas takes no custom property, so each colour is read once as the browser resolves it. */
export interface FieldInks {
  plate: string;
  innerPlate: string;
  dot: string;
  quietDot: string;
  /** The ring, and the core of a glow. */
  strong: string;
  light: (part: MarkPart, alpha: number) => string;
}

const HUES: readonly SessionHue[] = [1, 2, 3, 4, 5, null];

export function readInks(probe: HTMLElement): FieldInks {
  const read = (colour: string) => {
    probe.style.color = colour;
    return getComputedStyle(probe).color;
  };
  const channels = (colour: string) => (read(colour).match(/[\d.]+/g) ?? []).slice(0, 3).join(' ');
  const ofHue = new Map(HUES.map(hue => [hue, channels(sessionColour(hue))]));
  const ofNobody = channels(UNOWNED_COLOUR);
  return {
    plate: read('var(--color-elevated)'),
    innerPlate: read('var(--color-overlay-2)'),
    dot: read('var(--work-field-dot)'),
    quietDot: read('var(--work-field-dot-quiet)'),
    strong: read('var(--color-text-primary)'),
    light: ({ session }, alpha) => `rgb(${session ? ofHue.get(session.hue)! : ofNobody} / ${alpha})`,
  };
}

const ROOT_RADIUS = 9;
const INNER_RADIUS = 4;

function disc(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
}

/**
 * The plates and every file as a grey dot. `quiet` says for each plate how far it has stepped back,
 * 0 to 1. One path a dot: a single path of all of them is three times slower in WebKit. O(dots).
 */
export function paintGround(context: CanvasRenderingContext2D, field: FieldGeometry, inks: FieldInks, quiet: Float32Array): void {
  for (const plate of field.plates) {
    if (plate.kind === 'loose') continue;
    context.beginPath();
    context.roundRect(plate.x, plate.y, plate.w, plate.h, plate.level === 1 ? ROOT_RADIUS : INNER_RADIUS);
    context.fillStyle = inks.plate;
    context.fill();
    if (plate.level === 1) continue;
    context.fillStyle = inks.innerPlate;
    context.fill();
  }
  const draw = (ink: string, alphaOf: (home: number) => number) => {
    context.fillStyle = ink;
    for (let dot = 0; dot < field.x.length; dot += 1) {
      const alpha = alphaOf(field.home[dot]!);
      if (alpha === 0 || Number.isNaN(field.x[dot]!)) continue;
      context.globalAlpha = alpha;
      disc(context, field.x[dot]!, field.y[dot]!, dotRadius(field, dot));
      context.fill();
    }
    context.globalAlpha = 1;
  };
  draw(inks.dot, home => 1 - quiet[home]!);
  draw(inks.quietDot, home => quiet[home]!);
}

export interface LightsLook {
  nowMs: number;
  risen: Risen;
  /** Nothing moves: a glow stands whole for its minute. */
  still: boolean;
  /** Someone waits for the person, so the field steps back. */
  isDimmed: boolean;
}

const DIMMED = { mark: 0.84, halo: 0.45, core: 0.4 };
const FULL = { mark: 1, halo: 1, core: 0.75 };
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** The lit dots: a disc was read, a square is not committed, a halo is the last minute, a ring is two worktrees. O(marks). */
export function paintLights(context: CanvasRenderingContext2D, field: FieldGeometry, inks: FieldInks, marks: readonly { mark: Mark; alpha: number }[], look: LightsLook): void {
  const strength = look.isDimmed ? DIMMED : FULL;
  const larger = field.isOfFew ? 1.5 : 1;
  const drawn = marks.map(({ mark, alpha }) => {
    const part = mark.parts[0]!;
    const pitch = field.pitch[mark.dot]!;
    return {
      mark, alpha, part,
      x: field.x[mark.dot]!,
      y: field.y[mark.dot]!,
      size: lightSize(field, mark.dot),
      spread: Math.sqrt(clamp(pitch / 7, 1, 2)) * larger,
      glow: glowAt(part.atMs, look.risen.get(mark.dot) ?? null, look.nowMs, look.still),
    };
  });
  for (const { part, alpha, x, y, spread, glow } of drawn) {
    if (glow <= 0) continue;
    const radius = (11 + 7 * glow) * spread;
    const shade = context.createRadialGradient(x, y, 1.5, x, y, radius);
    const strongest = glow * strength.halo;
    shade.addColorStop(0, inks.light(part, Math.min(0.95, 0.7 * strongest)));
    shade.addColorStop(0.4, inks.light(part, 0.24 * strongest));
    shade.addColorStop(1, inks.light(part, 0));
    context.globalAlpha = alpha;
    context.fillStyle = shade;
    disc(context, x, y, radius);
    context.fill();
  }
  for (const { mark, part, alpha, x, y, size, glow } of drawn) {
    context.globalAlpha = alpha;
    context.fillStyle = inks.light(part, strength.mark);
    if (part.uncommitted) {
      const side = 2 * LIGHT_RADIUS * size;
      context.beginPath();
      context.roundRect(x - side / 2, y - side / 2, side, side, 1);
    } else disc(context, x, y, 2.5 * size);
    context.fill();
    if (glow > 0) {
      context.globalAlpha = alpha * Math.min(0.95, strength.core * glow);
      context.fillStyle = inks.strong;
      disc(context, x, y, 1.3 * size);
      context.fill();
    }
    if (mark.twice) {
      context.globalAlpha = alpha;
      context.strokeStyle = inks.strong;
      context.lineWidth = 1.5;
      disc(context, x, y, RING_RADIUS * size);
      context.stroke();
    }
  }
  context.globalAlpha = 1;
}

/** Sizes `canvas` for the screen's own pixels and clears it; the backing store is made again only when the size changed. */
export function clearedContext(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const context = canvas.getContext('2d');
  if (!context) return null;
  const zoom = canvas.getBoundingClientRect().width / canvas.offsetWidth || 1;
  const scale = (window.devicePixelRatio || 1) * zoom;
  const [across, down] = [Math.round(width * scale), Math.round(height * scale)];
  if (canvas.width !== across || canvas.height !== down) {
    canvas.width = across;
    canvas.height = down;
  }
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  return context;
}
