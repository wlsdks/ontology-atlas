/** Plays Moru's sheets in one element, a cell after the other at the times of the catalogue. */
import { TIMES } from './clip-times.js';

/** Of a sheet, in its own pixels. What lies under `floor` is hidden by the taskbar. */
const ALONE = { wide: 128, high: 128, floor: 100 };
const COMING = { wide: 224, high: 176, floor: 148 };
const PIXELS_OF_A_DOT = 2;

export const wantsNoMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** As near to `size` as keeps every dot of the drawing a whole number of the screen's pixels. */
function evenSize(size) {
  const dots = PIXELS_OF_A_DOT * size * devicePixelRatio;
  return (Math.max(1, Math.floor(dots + 0.01)) / dots) * size;
}

export class Figure {
  #element;
  #size;
  #turn = 0;
  /** The cell that stands now. */
  now = { clip: '', cell: 0 };

  constructor(element, size) {
    this.#element = element;
    this.#size = size;
  }

  shows(clip, cell) {
    this.now = { clip, cell };
    const cut = clip === 'peeks' ? COMING : ALONE, size = evenSize(this.#size), { style } = this.#element;
    style.width = `${cut.wide * size}px`;
    style.height = `${cut.floor * size}px`;
    style.backgroundImage = `url(${clip}.png)`;
    style.backgroundSize = `${cut.wide * size * TIMES[clip].length}px ${cut.high * size}px`;
    style.backgroundPosition = `${-cell * cut.wide * size}px 0`;
  }

  /** Resolves `true` once `last` stands, and `false` where he was given something else to do meanwhile. */
  async plays(clip, first, last) {
    const turn = ++this.#turn, step = last < first ? -1 : 1;
    if (wantsNoMotion()) {
      this.shows(clip, last);
      return true;
    }
    for (let cell = first; ; cell += step) {
      this.shows(clip, cell);
      if (cell === last) return true;
      await new Promise((done) => setTimeout(done, TIMES[clip][cell]));
      if (turn !== this.#turn) return false;
    }
  }
}

/** Each picture is there before he moves, so that no cell is missing in between. */
export const loads = (clips) =>
  Promise.all(clips.map((clip) => Object.assign(new Image(), { src: `${clip}.png` }).decode().catch(() => {})));

/** Atlas reads a press off the address and keeps the page where it is. */
export const presses = (what) => location.assign(`/press/${what}`);
