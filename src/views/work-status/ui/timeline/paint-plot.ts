import type { SessionHue } from '../../model/monitor-view';
import type { Paint } from './Drawing';
import { LANE, type PlacedBand, type PlotFrame } from './timeline-layout';
import type { LoadRecord, Moment, Scale } from './timeline-series';
import type { TimeWindow } from './timeline-series';
import { xOf, yOf } from './timeline-layout';
import { USE_STEP_MS, type UseBin } from './timeline-work';

const HATCH_PITCH = 9;
const HATCH_ALPHA = 0.05;
const OUTSIDE_ALPHA = 0.16;
const SESSION_ALPHA = 0.3;
/** Areas and bars are washes of a session's colour; its full colour is kept for the edge over an area. */
const AREA_ALPHA = 0.34;
const USES_ALPHA = 0.7;
const EDGE_FROM = 0.05;
const WAIT_ALPHA = 0.14;
const NOW_ALPHA = 0.55;
const BIN_GAP = 1.5;
const BIN_WIDE_AT_MOST = 22;
export const BAR_HEIGHT = 6;
export const BAR_INSET = 15;

/** The token of a session's colour. */
export const hueToken = (hue: SessionHue): string => `--work-session-${hue ?? 'more'}`;

export interface PlotDrawing {
  frame: PlotFrame;
  window: TimeWindow;
  /** `null` with the load switched off. */
  load: { record: LoadRecord; scale: Scale; nowValue: number | null; dim: boolean } | null;
  /** In the order of each moment's parts and each bin's counts. */
  hues: readonly SessionHue[];
  /** One session is charted, in its own colour. */
  single: boolean;
  waitSinceMs: number | null;
  bands: readonly PlacedBand[];
  bins: readonly UseBin[];
  usesTop: number;
}

/** Paints both panes: everything on the plot but words, plates and the crosshair. O(moments x sessions + bins x sessions). */
export const paintPlot = ({ frame, window, load, hues, single, waitSinceMs, bands, bins, usesTop }: PlotDrawing): Paint => (g, ink) => {
  const x = xOf(frame, window);
  const { left, width, right, top, foot } = frame;
  const rule = (at: number) => {
    const line = Math.round(at) + 0.5;
    g.beginPath();
    g.moveTo(left, line);
    g.lineTo(right, line);
    g.stroke();
  };

  if (load) {
    // Time before the record began is no gap in it.
    const gaps = load.record.unread.filter(({ why }) => why !== 'before');
    const y = yOf(frame, load.scale.top);
    g.lineWidth = 1;
    g.strokeStyle = ink('--color-divider');
    for (const tick of [0, ...load.scale.ticks]) rule(y(tick));

    g.save();
    g.strokeStyle = ink('--color-text-primary');
    g.globalAlpha = HATCH_ALPHA;
    g.beginPath();
    for (const { fromMs, toMs } of gaps) g.rect(x(fromMs), top, x(toMs) - x(fromMs), foot - top);
    g.clip();
    g.beginPath();
    for (let at = left - (foot - top); gaps.length > 0 && at < right; at += HATCH_PITCH) {
      g.moveTo(at, foot);
      g.lineTo(at + foot - top, top);
    }
    g.stroke();
    g.restore();

    g.save();
    g.beginPath();
    g.rect(left, 0, width, foot + 1);
    g.clip();
    if (load.dim) g.globalAlpha = NOW_ALPHA;
    const lineInk = single ? ink(hueToken(hues[0] ?? null)) : ink('--color-text-primary');
    const trace = (run: readonly Moment[], value: (moment: Moment) => number) => run.forEach((moment, index) => g[index === 0 ? 'moveTo' : 'lineTo'](x(moment.atMs), y(value(moment))));
    const area = (run: readonly Moment[], from: (moment: Moment) => number, to: (moment: Moment) => number, colour: string, alpha: number) => {
      g.save();
      g.globalAlpha *= alpha;
      g.fillStyle = colour;
      g.beginPath();
      trace(run, to);
      for (const moment of run.toReversed()) g.lineTo(x(moment.atMs), y(from(moment)));
      g.closePath();
      g.fill();
      g.restore();
    };
    for (const run of load.record.runs) {
      if (single) area(run, () => 0, moment => moment.value, lineInk, SESSION_ALPHA);
      else {
        const upTo = (count: number) => (moment: Moment) => {
          let sum = 0;
          for (let index = 0; index < count; index += 1) sum += moment.parts[index]!;
          return sum;
        };
        const held = upTo(hues.length);
        area(run, held, moment => Math.max(moment.value, held(moment)), ink('--work-unheld'), OUTSIDE_ALPHA);
        hues.forEach((hue, index) => {
          area(run, upTo(index), upTo(index + 1), ink(hueToken(hue)), AREA_ALPHA);
          g.strokeStyle = ink(hueToken(hue));
          g.lineWidth = 1.25;
          g.beginPath();
          // A session that used nothing has no edge: it would lie over that of the one below.
          run.forEach((moment, at) => {
            const [before, up] = [run[at - 1], upTo(index + 1)];
            if (!before || Math.max(before.parts[index]!, moment.parts[index]!) < EDGE_FROM) return;
            g.moveTo(x(before.atMs), y(up(before)));
            g.lineTo(x(moment.atMs), y(up(moment)));
          });
          g.stroke();
        });
      }
      g.strokeStyle = lineInk;
      g.lineWidth = 1.75;
      g.beginPath();
      trace(run, moment => moment.value);
      g.stroke();
    }
    g.restore();

    if (waitSinceMs !== null) {
      g.save();
      g.globalAlpha = WAIT_ALPHA;
      g.fillStyle = ink('--color-status-warning');
      const from = Math.max(left, x(waitSinceMs));
      g.fillRect(from, top, right - from, foot - top);
      g.restore();
    }
    if (load.nowValue !== null) {
      g.save();
      g.globalAlpha = NOW_ALPHA;
      g.strokeStyle = lineInk;
      g.lineWidth = 1;
      g.setLineDash([2, 4]);
      rule(y(load.nowValue));
      g.restore();
    }
  }

  for (const { band, lane, from, to } of bands) {
    g.fillStyle = ink(hueToken(band.session.hue));
    g.beginPath();
    g.roundRect(from, frame.lanesTop + lane * LANE + BAR_INSET, to - from, BAR_HEIGHT, BAR_HEIGHT / 2);
    g.fill();
  }

  g.lineWidth = 1;
  g.strokeStyle = ink('--color-divider');
  rule(frame.usesTop);
  rule(frame.usesFoot);
  const high = frame.usesFoot - frame.usesTop;
  g.save();
  g.beginPath();
  g.rect(left, frame.usesTop - 1, width, high + 1);
  g.clip();
  g.globalAlpha = USES_ALPHA;
  for (const { atMs, counts } of bins) {
    const room = x(atMs + USE_STEP_MS) - x(atMs);
    const wide = Math.min(BIN_WIDE_AT_MOST, room - 2 * BIN_GAP);
    const from = x(atMs) + (room - wide) / 2;
    let at = frame.usesFoot;
    counts.forEach((count, index) => {
      if (count === 0) return;
      const tall = (high * count) / usesTop;
      g.fillStyle = ink(hueToken(hues[index] ?? null));
      g.fillRect(from, at - tall, wide, Math.max(1, tall - 1));
      at -= tall;
    });
  }
  g.restore();
};

const SPARK_LEAST_PX = 4;

/** A line of one session, or of the whole computer, over the last fifteen minutes; broken where nothing was read. */
export const paintSpark = (record: LoadRecord, window: TimeWindow, scaleTop: number, token: string, width: number, height: number): Paint => (g, ink) => {
  const x = (atMs: number) => 1 + ((width - 2) * (atMs - window.fromMs)) / (window.toMs - window.fromMs);
  const y = (value: number) => height - 1 - ((height - 2) * value) / scaleTop;
  // Narrower than this a line is a speck: the first minute of a record says nothing at this size.
  const drawn = record.runs.flat();
  if (drawn.length < 2 || x(drawn.at(-1)!.atMs) - x(drawn[0]!.atMs) < SPARK_LEAST_PX) return;
  g.strokeStyle = ink(token);
  g.lineWidth = 1.5;
  g.beginPath();
  for (const run of record.runs) run.forEach((moment, index) => g[index === 0 ? 'moveTo' : 'lineTo'](x(moment.atMs), y(moment.value)));
  g.stroke();
};
