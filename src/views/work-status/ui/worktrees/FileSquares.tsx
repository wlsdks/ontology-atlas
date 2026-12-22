import { useLayoutEffect, useRef, useState } from 'react';

import { PITCH, SQUARE, squareLayout } from './file-squares';

/** Room around the squares for the glow, which the canvas would cut. */
const GLOW = 10;

/** One square a file not committed, newest first, in the colour of the one session at work there. */
export function FileSquares({ count, glowing, colour }: { count: number; glowing: number; colour: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);
  const { perLine, shown, lines } = squareLayout(count, width);
  const height = lines * PITCH - (PITCH - SQUARE);

  useLayoutEffect(() => {
    const surface = canvas.current;
    const context = surface?.getContext('2d');
    if (!surface || !context || width === 0) return;
    const scale = (window.devicePixelRatio || 1) * surface.currentCSSZoom;
    surface.width = (width + 2 * GLOW) * scale;
    surface.height = (height + 2 * GLOW) * scale;
    context.scale(scale, scale);
    context.translate(GLOW, GLOW);
    // A canvas takes no custom property, so the colour is read back as the browser resolved it.
    const ink = getComputedStyle(surface).color;
    context.fillStyle = ink;
    context.shadowColor = ink;
    for (let index = shown - 1; index >= 0; index -= 1) {
      const glows = index < glowing;
      context.shadowBlur = glows ? GLOW * scale : 0;
      context.beginPath();
      context.roundRect((index % perLine) * PITCH, Math.floor(index / perLine) * PITCH, SQUARE, SQUARE, 1.5);
      context.fill();
      // One shadow alone is too faint on the row's ground.
      if (glows) context.fill();
    }
  }, [width, height, shown, perLine, glowing, colour]);

  return (
    <div ref={box} className="relative min-w-0" style={{ height }}>
      <canvas ref={canvas} aria-hidden data-testid="worktree-files" data-shown={shown} data-glowing={Math.min(glowing, shown)} className="pointer-events-none absolute" style={{ color: colour, left: -GLOW, top: -GLOW, width: width + 2 * GLOW, height: height + 2 * GLOW }} />
    </div>
  );
}
