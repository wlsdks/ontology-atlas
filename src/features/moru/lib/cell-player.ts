import { cellDurations, cellSheetUrl, type CellRun, type FigureCell } from '../model/figure-clips';

export interface CellPlayer {
  /** Shows one cell and asks for no frame. */
  hold(cell: FigureCell): void;
  /** Plays the runs one after another, then holds `held`. */
  play(runs: readonly CellRun[], held: FigureCell): void;
  /** Lets what plays go on, and holds `held` after it. */
  thenHold(held: FigureCell): void;
  readonly isPlaying: boolean;
  stop(): void;
}

/** Moves a sheet behind a one-cell window. `strip` is the sheet; React must not write its style. */
export function createCellPlayer(strip: HTMLElement, size: 64 | 128): CellPlayer {
  let running: Animation | null = null;
  let heldAfter: FigureCell | null = null;

  const show = ({ clip, cell }: FigureCell) => {
    strip.style.width = `${cellDurations(clip).length * size}px`;
    strip.style.height = `${size}px`;
    strip.style.backgroundImage = `url("${cellSheetUrl(clip, size)}")`;
    strip.style.transform = `translateX(${-cell * size}px)`;
    strip.dataset.moruCell = `${clip}:${cell}`;
  };
  const stop = () => {
    const stopped = running;
    running = null;
    if (!stopped) return;
    stopped.onfinish = null;
    stopped.cancel();
  };
  const hold = (cell: FigureCell) => {
    stop();
    show(cell);
  };
  const play = (runs: readonly CellRun[], held: FigureCell) => {
    const [run, ...rest] = runs;
    if (!run || typeof strip.animate !== 'function') return hold(held);
    stop();
    show({ clip: run.clip, cell: run.to });
    const durations = cellDurations(run.clip).slice(run.from, run.to + 1);
    const total = durations.reduce((sum, ms) => sum + ms, 0);
    let elapsed = 0;
    const keyframes: Keyframe[] = durations.map((ms, index) => {
      const keyframe = { transform: `translateX(${-(run.from + index) * size}px)`, offset: elapsed / total, easing: 'steps(1, end)' };
      elapsed += ms;
      return keyframe;
    });
    keyframes.push({ transform: `translateX(${-run.to * size}px)`, offset: 1 });
    running = strip.animate(keyframes, { duration: total });
    heldAfter = held;
    running.onfinish = () => {
      running = null;
      play(rest, heldAfter ?? held);
    };
  };
  const thenHold = (held: FigureCell) => {
    if (running) heldAfter = held;
    else hold(held);
  };

  return {
    hold,
    play,
    thenHold,
    stop,
    get isPlaying() {
      return running !== null;
    },
  };
}
