import { between, clamp, easeOut, easeOutLong, mix } from '../../../../lib/scene/easing';
import { circle } from '../../../opening/scenes/map/glow';
import { PRESSED, type Point } from './camera';
import { COPPER, GROUND, LILAC } from './colors';
import type { Frame } from './frame';
import { restingAt } from './lighting';
import type { Place } from './places';

/** The marks themselves and the twigs that hold a domain's concepts to it. */

const LIT_TWIG = { own: 0.62, user: 0.95, beside: 0.3 } as const;

export function drawTwigs(paint: CanvasRenderingContext2D, { shop, at, seen, awake, lit, back }: Frame) {
  for (const { index, parent, kind } of shop.places) {
    if (parent < 0) continue;
    const from = at[parent];
    const to = at[index];
    const shown = Math.min(seen[index]!, seen[parent]!);
    if (!from || !to || shown <= 0) continue;
    const { share, as } = lit[index]!;
    const resting = restingAt(0.12, kind === 'piece' ? 0.26 : 0.44, awake[index]!, back);
    paint.globalAlpha = Math.max(resting, as ? LIT_TWIG[as] * share : 0) * shown;
    paint.strokeStyle = as === 'own' ? `rgb(${LILAC})` : as === 'user' ? `rgb(${COPPER})` : '#8e919b';
    paint.lineWidth = (as === 'user' ? 1.9 : 1.05) * to.k * (kind === 'piece' ? 0.7 : 1);
    paint.beginPath();
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
    paint.stroke();
  }
}

interface Ink {
  ring: string;
  core: string;
}

function inkOf(place: Place, { lit }: Frame): Ink {
  const { share, as } = lit[place.index]!;
  const shows = share > 0.1 ? as : null;
  if (place.kind === 'concept') {
    if (shows === 'own') return { ring: '#aeb4ff', core: '#8a90ee' };
    if (shows === 'user') return { ring: `rgb(${COPPER})`, core: '#f3d9c8' };
    return { ring: '#9c9fa9', core: '#82858e' };
  }
  if (shows === 'own') return { ring: '#aeb4ff', core: '#9aa2ff' };
  if (shows === 'user') return { ring: '#fbe3d3', core: '#d9dbe2' };
  return { ring: '#a9acb5', core: '#82858e' };
}

/** `heavy` is the one concept drawn a little larger, for the pieces crowded around it. */
export function drawMarks(paint: CanvasRenderingContext2D, frame: Frame, heavy: Place) {
  const { shop, at, seen, awake, lit, back, lights } = frame;
  const farFirst = [...shop.places].sort((a, b) => (at[b.index]?.far ?? 0) - (at[a.index]?.far ?? 0));
  for (const place of farFirst) {
    const point = at[place.index];
    const shown = seen[place.index]!;
    if (!point || shown < 0.02) continue;
    const { share, as } = lit[place.index]!;
    const strength = Math.max(restingAt(0.3, 0.95, awake[place.index]!, back), share * (as === 'beside' ? 0.8 : 1)) * shown;
    if (place.kind === 'piece') {
      const own = as === 'own' && share > 0.1;
      paint.globalAlpha = strength * 0.85;
      paint.fillStyle = own ? '#868cf0' : '#8d909b';
      circle(paint, point.x, point.y, (own ? 4.2 : 2.6) * point.k);
      paint.fill();
      continue;
    }
    if (place.kind === 'concept') {
      drawDisc(paint, point, (place === heavy ? 9.5 : 7.5) * point.k, inkOf(place, frame), strength, 1.6, 0.58);
      continue;
    }
    const arrived = lights.flatMap(({ users }) => users).find(({ domain }) => domain === place.index)?.arrived ?? 0;
    const swell = as === 'user' ? 1 + 0.22 * Math.sin(Math.PI * clamp(arrived / 0.45)) : 1;
    const radius = 17 * point.k;
    drawDisc(paint, point, radius * swell, inkOf(place, frame), strength, 2.7, 0.6);
    const focus = lights.find(({ domain }) => domain === place.index);
    if (!focus) continue;
    paint.globalAlpha = focus.own;
    paint.strokeStyle = '#aeb4ff';
    paint.lineWidth = 2 * point.k;
    circle(paint, point.x, point.y, radius * mix(2.1, 1.42, easeOutLong(between(focus.since, 0, 0.4))));
    paint.stroke();
  }
}

/** A ring and its core on a small plate of ground, so no line runs through a mark. */
function drawDisc(paint: CanvasRenderingContext2D, { x, y, k }: Point, radius: number, { ring, core }: Ink, strength: number, width: number, coreShare: number) {
  paint.globalAlpha = strength;
  paint.fillStyle = GROUND;
  circle(paint, x, y, radius + 1.4 * k);
  paint.fill();
  paint.strokeStyle = ring;
  paint.lineWidth = width * k;
  circle(paint, x, y, radius);
  paint.stroke();
  paint.fillStyle = core;
  circle(paint, x, y, radius * coreShare);
  paint.fill();
}

/** The press itself: a ring that closes on the domain just before it lights. */
export function drawPress(paint: CanvasRenderingContext2D, { t, at }: Frame, pressed: Place) {
  const closing = between(t, PRESSED - 0.4, PRESSED);
  const point = at[pressed.index];
  if (!point || closing <= 0 || closing >= 1) return;
  paint.globalAlpha = 0.75 * Math.sin(Math.PI * closing);
  paint.strokeStyle = '#fff';
  paint.lineWidth = 1.6 * point.k;
  circle(paint, point.x, point.y, mix(46, 27, easeOut(closing)) * point.k);
  paint.stroke();
}
