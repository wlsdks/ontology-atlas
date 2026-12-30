import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { cn } from '@/shared/lib/cn';

/** Reads a colour token as the page resolves it. */
export type Ink = (token: string) => string;
export type Paint = (context: CanvasRenderingContext2D, ink: Ink) => void;

export interface Box {
  width: number;
  height: number;
}

function watchBox(measured: HTMLElement, tell: (next: (now: Box | null) => Box) => void): () => void {
  const measure = () => {
    const next = { width: measured.clientWidth, height: measured.clientHeight };
    tell(now => (now?.width === next.width && now.height === next.height ? now : next));
  };
  measure();
  const resized = new ResizeObserver(measure);
  resized.observe(measured);
  return () => resized.disconnect();
}

/** The size of an element, `null` until it is measured. */
export function useBox(element: RefObject<HTMLElement | null>): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => (element.current ? watchBox(element.current, setBox) : undefined), [element]);
  return box;
}

/** The same of an element that comes and goes while the page stands. */
export function useBoxOf(element: HTMLElement | null): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => (element ? watchBox(element, setBox) : undefined), [element]);
  return element && box;
}

/** A canvas that is painted again when its size or `paint` changes, and not otherwise. */
export function Drawing({ width, height, paint, className, testId }: Box & { paint: Paint; className?: string; testId?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const surface = canvas.current;
    const context = surface?.getContext('2d');
    if (!surface || !context) return;
    const scale = (window.devicePixelRatio || 1) * (surface.currentCSSZoom ?? 1);
    surface.width = Math.round(width * scale);
    surface.height = Math.round(height * scale);
    context.scale(scale, scale);
    context.lineJoin = 'round';
    const style = getComputedStyle(surface);
    paint(context, token => style.getPropertyValue(token).trim());
  }, [width, height, paint]);
  return <canvas ref={canvas} aria-hidden data-testid={testId} className={cn('pointer-events-none absolute', className)} style={{ width, height }} />;
}
