import { useLayoutEffect, useRef, useState } from 'react';

import { dotSizePx } from './excess';

const PAST_LIMIT_ALPHA = 0.62;

/** One dot for each step of a figure, white up to its limit and in the board's bar ink past it. O(count). */
export function ExcessDots({ count, limit }: { count: number; limit: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [screen, setScreen] = useState({ widthPx: 0, pixelRatio: 1 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => {
      const widthPx = Math.floor(element.clientWidth);
      const pixelRatio = (window.devicePixelRatio || 1) * (element.currentCSSZoom || 1);
      setScreen((before) => (before.widthPx === widthPx && before.pixelRatio === pixelRatio ? before : { widthPx, pixelRatio }));
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      resized.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const { widthPx, pixelRatio } = screen;
  const { pitchPx, sidePx } = dotSizePx(count);
  const perLine = Math.max(1, Math.floor((widthPx + pitchPx - sidePx) / pitchPx));
  const heightPx = widthPx === 0 ? 0 : Math.ceil(count / perLine) * pitchPx;

  useLayoutEffect(() => {
    const surface = canvas.current;
    if (!surface || widthPx === 0) return;
    const context = surface.getContext('2d');
    if (!context) return;
    surface.width = widthPx * pixelRatio;
    surface.height = heightPx * pixelRatio;
    context.scale(pixelRatio, pixelRatio);
    // A canvas takes no custom property, so both inks are read back as the browser resolved them.
    const inks = getComputedStyle(surface);
    context.fillStyle = inks.getPropertyValue('--color-text-primary');
    for (let index = 0; index < count; index += 1) {
      if (index === limit) {
        context.fillStyle = inks.getPropertyValue('--color-indigo-accent');
        context.globalAlpha = PAST_LIMIT_ALPHA;
      }
      context.fillRect((index % perLine) * pitchPx, Math.floor(index / perLine) * pitchPx, sidePx, sidePx);
    }
  }, [count, limit, widthPx, heightPx, pixelRatio, perLine, pitchPx, sidePx]);

  return (
    <div ref={box} className="min-w-0" style={{ height: heightPx }}>
      <canvas ref={canvas} aria-hidden data-testid="harness-improve-dots" data-dots={count} data-dots-to-limit={limit} className="block" style={{ width: widthPx, height: heightPx }} />
    </div>
  );
}
