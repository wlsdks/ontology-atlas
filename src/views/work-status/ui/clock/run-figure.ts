import { useLayoutEffect, useState } from 'react';

import { figureWidthOf } from './row-geometry';

/**
 * The clock's numbers, read from the `--work-run-*` tokens on the panel so the tokens stay the one
 * source: the figure's width (its share of the panel), the fade where an older line enters, and the
 * mark heights SVG needs as numbers.
 */
export interface RunFigure {
  width: number;
  fade: number;
  mark: number;
  laneMark: number;
  waitBar: number;
}

const NO_FIGURE: RunFigure = { width: 0, fade: 0, mark: 0, laneMark: 0, waitBar: 0 };

function readFigure(element: HTMLElement): RunFigure {
  const style = getComputedStyle(element);
  const number = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    width: figureWidthOf(element.clientWidth, number('--work-run-figure-share')),
    fade: number('--work-run-fade'),
    mark: number('--work-run-mark-h'),
    laneMark: number('--work-run-lane-mark-h'),
    waitBar: number('--work-run-wait-bar-h'),
  };
}

const same = (a: RunFigure, b: RunFigure) =>
  a.width === b.width && a.fade === b.fade && a.mark === b.mark && a.laneMark === b.laneMark && a.waitBar === b.waitBar;

/** The figure of `element`, the list panel, measured again whenever it mounts or changes width. */
export function useRunFigure(element: HTMLElement | null): RunFigure {
  const [figure, setFigure] = useState(NO_FIGURE);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const next = readFigure(element);
      setFigure(current => (same(current, next) ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return figure;
}
