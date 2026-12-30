import type { Browser } from "@playwright/test";

import type { PictureDifference } from "../../../../src/views/download/lib/play/moments";
import type { Box } from "./story-boxes";

/** Lays real parts of the app under and over each other into one picture, in the browser that shot them, so no image library is needed. */

export interface Piece {
  png: Buffer;
  /** Pixels of the part's picture for one of the page. */
  scale: number;
  /** Which part of it, in the page's pixels; all of it by default. */
  from?: Box;
  at: Box;
  radius: number;
  /** Fills what the part does not reach. */
  ground?: string;
}
/** Everything laid before it goes into the dark, as behind the app's own question. */
export interface Veil { veil: number }

/** Every picture of one set at one size, in the order they are shown. */
export interface PictureSet { width: number; height: number; scale: number; quality: number; pictures: readonly { name: string; layers: readonly (Piece | Veil)[]; /** Kept whole, for a page that shows it by itself. */ isAlone?: boolean }[] }
/** A picture as it is kept: whole, or only the rectangle in which it differs from another; without a `webp` it is that other one. */
export interface Kept { name: string; webp: Buffer | null; differsFrom: PictureDifference | null }

/** A rectangle larger than this share of the picture saves too little to be worth a second file on the screen. */
const WORTH_KEEPING = 0.5;
/** Air around that rectangle, in the picture's own pixels: lossy letters under it leave dust beyond their edge. */
const AIR = 16;

export async function composePictures(browser: Browser, { pictures, ...set }: PictureSet): Promise<Kept[]> {
  const page = await browser.newPage();
  try {
    await page.evaluate(() => { (window as unknown as { wholes: unknown[] }).wholes = []; });
    const kept: Kept[] = [];
    for (const { name, layers, isAlone = false } of pictures) {
      const sent = layers.map((layer) => ("veil" in layer ? layer : { ...layer, png: layer.png.toString("base64") }));
      const { url, of, box }: { url: string | null; of: string | null; box: Box | null } = await page.evaluate(async ({ name, width, height, scale, quality, layers, worth, air, isAlone }) => {
        const wholes = (window as unknown as { wholes: { name: string; pixels: Uint32Array }[] }).wholes;
        const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(width * scale), height: Math.round(height * scale) });
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.imageSmoothingQuality = "high";
        context.scale(scale, scale);
        for (const layer of layers) {
          if ("veil" in layer) {
            context.save();
            context.globalCompositeOperation = "source-atop";
            context.fillStyle = `rgba(0, 0, 0, ${layer.veil})`;
            context.fillRect(0, 0, width, height);
            context.restore();
            continue;
          }
          const image = new Image();
          image.src = `data:image/png;base64,${layer.png}`;
          await image.decode();
          const [x, y, wide, high] = layer.at;
          const [fromX, fromY, fromWide, fromHigh] = layer.from ?? [0, 0, image.naturalWidth / layer.scale, image.naturalHeight / layer.scale];
          context.save();
          context.beginPath();
          context.roundRect(x, y, wide, high, layer.radius);
          context.clip();
          if (layer.ground) {
            context.fillStyle = layer.ground;
            context.fillRect(x, y, wide, high);
          }
          const taken = [Math.min(fromWide, wide), Math.min(fromHigh, high)] as const;
          context.drawImage(image, fromX * layer.scale, fromY * layer.scale, taken[0] * layer.scale, taken[1] * layer.scale, x, y, taken[0], taken[1]);
          context.restore();
        }
        const pixels = new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
        const across = canvas.width;
        let best: { of: string; from: [number, number]; to: [number, number]; share: number } | null = null;
        for (const whole of wholes) {
          let [left, top, right, foot] = [across, canvas.height, 0, 0];
          for (let index = 0; index < pixels.length; index += 1) {
            if (pixels[index] === whole.pixels[index]) continue;
            const [x, y] = [index % across, Math.floor(index / across)];
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            top = Math.min(top, y);
            foot = y + 1;
          }
          const share = right > left ? ((right - left) * (foot - top)) / pixels.length : 0;
          if (!best || share < best.share) best = { of: whole.name, from: [left, top], to: [right, foot], share };
        }
        if (best?.share === 0 && !isAlone) return { url: null, of: best.of, box: null };
        if (best) {
          best.from = [Math.max(0, best.from[0] - air), Math.max(0, best.from[1] - air)];
          best.to = [Math.min(across, best.to[0] + air), Math.min(canvas.height, best.to[1] + air)];
        }
        // Laid over another picture, a see-through corner would let that one show.
        let isOpaque = true;
        if (best) for (let y = best.from[1]; y < best.to[1] && isOpaque; y += 1) for (let x = best.from[0]; x < best.to[0]; x += 1) if (pixels[y * across + x]! >>> 24 !== 255) isOpaque = false;
        if (!best || isAlone || best.share > worth || !isOpaque) {
          wholes.push({ name, pixels });
          return { url: canvas.toDataURL("image/webp", quality), of: null, box: null };
        }
        const [wide, high] = [best.to[0] - best.from[0], best.to[1] - best.from[1]];
        const part = Object.assign(document.createElement("canvas"), { width: wide, height: high });
        part.getContext("2d")!.drawImage(canvas, best.from[0], best.from[1], wide, high, 0, 0, wide, high);
        const box = [best.from[0], best.from[1], wide, high].map((value) => Math.round((value / scale) * 100) / 100) as unknown as [number, number, number, number];
        return { url: part.toDataURL("image/webp", quality), of: best.of, box };
      }, { name, ...set, layers: sent, worth: WORTH_KEEPING, air: AIR, isAlone });
      if (url && !url.startsWith("data:image/webp;base64,")) throw new Error("this Chromium cannot encode WebP");
      kept.push({ name, webp: url ? Buffer.from(url.slice(url.indexOf(",") + 1), "base64") : null, differsFrom: of ? { from: of, ...(box && { box }) } : null });
    }
    return kept;
  } finally {
    await page.close();
  }
}

/** The colour of one point of a window's picture, in the page's pixels. */
export async function colorAt(browser: Browser, png: Buffer, scale: number, [x, y]: readonly [x: number, y: number]): Promise<string> {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ([data, atX, atY]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d")!;
      context.drawImage(image, -atX, -atY);
      return `rgb(${[...context.getImageData(0, 0, 1, 1).data].slice(0, 3)})`;
    }, [png.toString("base64"), Math.round(x * scale), Math.round(y * scale)] as const);
  } finally {
    await page.close();
  }
}
