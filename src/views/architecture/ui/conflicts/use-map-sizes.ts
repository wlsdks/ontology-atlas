import { useLayoutEffect, useState, type RefObject } from 'react';

export interface MapSizes {
  width: number;
  names: ReadonlyMap<string, number>;
  labels: ReadonlyMap<string, number>;
}

const NOTHING_MEASURED: MapSizes = { width: 0, names: new Map(), labels: new Map() };

/** The width a label takes with its name whole, measured past the limit the last layout gave it. */
function uncutWidth(label: HTMLElement): number {
  const limit = label.style.maxWidth;
  label.style.maxWidth = 'none';
  const width = Math.ceil(label.getBoundingClientRect().width);
  label.style.maxWidth = limit;
  return width;
}

const isSame = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>) =>
  a.size === b.size && [...a].every(([key, width]) => Math.abs((b.get(key) ?? -Infinity) - width) <= 1);

/** The box's width, each name as it stands (`data-map-name`) and each label uncut (`data-map-label`); `parts` changes when they do. */
export function useMapSizes(boxRef: RefObject<HTMLElement | null>, parts: string): MapSizes {
  const [sizes, setSizes] = useState(NOTHING_MEASURED);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const names = [...box.querySelectorAll<HTMLElement>('[data-map-name]')];
    const labels = [...box.querySelectorAll<HTMLElement>('[data-map-label]')];
    const measure = () => {
      const next: MapSizes = {
        width: box.clientWidth,
        names: new Map(names.map((part) => [part.dataset.mapName!, Math.ceil(part.getBoundingClientRect().width)])),
        labels: new Map(labels.map((part) => [part.dataset.mapLabel!, uncutWidth(part)])),
      };
      setSizes((last) => (last.width === next.width && isSame(last.names, next.names) && isSame(last.labels, next.labels) ? last : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    for (const part of [box, ...names, ...labels]) observer.observe(part);
    return () => observer.disconnect();
  }, [boxRef, parts]);
  return sizes;
}
