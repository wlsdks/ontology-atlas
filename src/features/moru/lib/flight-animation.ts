import { hitBox, MORU_BODY, type Point } from '../model/body';
import { cellSheetUrl, faceUrl } from '../model/figure-clips';
import { flightPositions, flightStretches, type Flight, type FlightCell } from '../model/flight';

export interface RunningFlight {
  flight: Flight;
  /** Where he is drawn now, for a flight that turns him round. */
  pointNow(): Point;
  cancel(): void;
}

const at = (point: Point) => `translate(${point.x}px, ${point.y}px)`;
const keyOf = ({ clip, cell, size }: FlightCell) => `${clip}:${cell}:${size}`;

/**
 * Draws the flight inside `mover`, whose own corner is the window's. Only `transform` and `opacity`
 * move, each cell laid out once and shown in its turn, so the compositor carries it alone.
 */
export function runFlight(mover: HTMLElement, flight: Flight, onLanded: () => void): RunningFlight {
  const duration = flight.durationMs;
  const cells = new Map<string, { cell: FlightCell; from: number; to: number }[]>();
  for (const stretch of flightStretches(flight)) {
    const key = keyOf(stretch);
    cells.set(key, [...(cells.get(key) ?? []), { cell: stretch, from: stretch.startMs / duration, to: stretch.endMs / duration }]);
  }
  mover.replaceChildren(...[...cells].map(([key, shown]) => {
    const element = cellElement(shown[0]!.cell);
    element.dataset.moruFlightCell = key;
    element.animate(turns(shown), { duration, fill: 'both' });
    return element;
  }), hand());
  const moving = mover.animate(
    flightPositions(flight).map(({ offset, point }) => ({ offset, transform: at(point) })),
    { duration, fill: 'both' },
  );
  moving.onfinish = onLanded;
  return {
    flight,
    pointNow: () => flight.pointAt(typeof moving.currentTime === 'number' ? moving.currentTime : duration),
    cancel: () => {
      moving.onfinish = null;
      moving.cancel();
      mover.replaceChildren();
    },
  };
}

/** The part of him a hand can meet on the way; the cells are larger than he is. */
function hand(): HTMLElement {
  const box = hitBox({ x: 0, y: 0 }, 64);
  const element = document.createElement('span');
  Object.assign(element.style, {
    position: 'absolute', pointerEvents: 'auto',
    left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px`,
  });
  return element;
}

/** One cell seen only in its own stretches of the flight. */
function turns(shown: readonly { from: number; to: number }[]): Keyframe[] {
  const keyframes: Keyframe[] = [];
  const put = (offset: number, opacity: number) => {
    const last = keyframes.at(-1);
    if (last && last.offset === offset) last.opacity = opacity;
    else keyframes.push({ offset, opacity, easing: 'steps(1, end)' });
  };
  put(0, 0);
  for (const { from, to } of shown) {
    put(from, 1);
    if (to < 1) put(to, 0);
  }
  if (keyframes.at(-1)!.offset !== 1) put(1, keyframes.at(-1)!.opacity as number);
  return keyframes;
}

function cellElement({ clip, cell, size, flipped }: FlightCell): HTMLElement {
  const element = document.createElement('span');
  const { feet } = MORU_BODY[size];
  const url = clip === 'face' ? faceUrl('portrait') : cellSheetUrl(clip, size === 128 ? 128 : 64);
  Object.assign(element.style, {
    position: 'absolute',
    left: `${-feet.x}px`,
    top: `${-feet.y}px`,
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: `url("${url}")`,
    backgroundPosition: `${-cell * size}px 0`,
    imageRendering: 'pixelated',
    opacity: '0',
    transform: flipped ? 'scaleX(-1)' : '',
  });
  return element;
}
