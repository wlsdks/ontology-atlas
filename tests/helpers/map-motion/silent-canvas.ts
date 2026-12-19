import { productTextWidth } from "./product-text-widths";

const NOOP = () => undefined;
/** Any canvas member the paint reads and a test does not answers a no-op. */
const ANY_METHOD: object = new Proxy({}, { get: () => NOOP });
const PAINT_METHODS = [
  "arc", "arcTo", "beginPath", "bezierCurveTo", "clearRect", "clip", "closePath", "drawImage", "ellipse", "fill", "fillRect", "fillText",
  "lineTo", "moveTo", "quadraticCurveTo", "rect", "resetTransform", "restore", "roundRect", "save", "scale", "setLineDash", "setTransform",
  "stroke", "strokeRect", "strokeText", "translate",
];

/**
 * A canvas context that draws nothing and measures text as the app's font sets it, or with `measure`.
 * The methods a frame calls are own properties, so each call is a plain property read rather than a
 * Proxy trap; any other member comes from `ANY_METHOD`.
 */
export function silentContext(measure: (text: string, font: string) => number = productTextWidth): CanvasRenderingContext2D {
  const ctx = Object.create(ANY_METHOD) as Record<string, unknown>;
  Object.assign(ctx, { globalCompositeOperation: "source-over", globalAlpha: 1, font: "10px sans-serif", lineWidth: 1 });
  for (const name of PAINT_METHODS) ctx[name] = NOOP;
  ctx.measureText = (text: unknown) => ({ width: measure(String(text), String(ctx.font)) });
  ctx.createLinearGradient = () => ({ addColorStop: NOOP });
  ctx.createRadialGradient = () => ({ addColorStop: NOOP });
  ctx.getLineDash = () => [];
  ctx.getTransform = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  return ctx as unknown as CanvasRenderingContext2D;
}

/** A silent context that counts the calls the paint makes on it, so a test can say a frame drew nothing. */
export function countingContext() {
  const context = silentContext();
  const methods = context as unknown as Record<string, unknown>;
  let calls = 0;
  for (const name of PAINT_METHODS) methods[name] = () => void (calls += 1);
  return {
    context,
    /** The calls since the last `take`. */
    take: () => {
      const made = calls;
      calls = 0;
      return made;
    },
  };
}
