#!/usr/bin/env node
/**
 * `pnpm ui:values -- <screenshot.png> [...]`: where a screen's weight falls. Each screenshot is
 * blurred, reduced to three flat values (dark, middle, light) and written beside the original as
 * `<name>-values.png`, with the centre of visual weight marked by a ring and the largest light
 * regions boxed. The printout names the share of the light value, the weight centre and those
 * regions as percentages of the picture; a pixel weighs by how far it stands from the ground. It judges nothing: the designer checks that the light
 * value holds the screen's hero and nothing else (`.claude/agents/product-designer.md`).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = "usage: pnpm ui:values -- <screenshot.png> [...] [--width=480] [--cuts=60,93]";

export function parseValuesArgs(argv, { cwd = process.cwd() } = {}) {
  const options = { images: [], width: 480, cuts: [60, 93] };
  for (const arg of argv) {
    if (arg === "--") continue;
    const [, key, value] = /^--(width|cuts)=(.+)$/.exec(arg) ?? [];
    if (key === "width") {
      if (!/^[1-9]\d*$/.test(value)) throw new Error(`--width takes a positive integer, got "${value}"`);
      options.width = Number(value);
    } else if (key === "cuts") {
      const cuts = value.split(",").map(Number);
      if (cuts.length !== 2 || !cuts.every((cut) => cut > 0 && cut < 100) || cuts[0] >= cuts[1]) {
        throw new Error(`--cuts takes two rising percentiles between 0 and 100, got "${value}"`);
      }
      options.cuts = cuts;
    } else if (arg.startsWith("--")) throw new Error(`unknown argument: ${arg}\n${USAGE}`);
    else {
      const full = path.resolve(cwd, arg);
      if (!existsSync(full)) throw new Error(`no such image: ${full}`);
      options.images.push(full);
    }
  }
  if (options.images.length === 0) throw new Error(USAGE);
  return options;
}

/** The lightness below which the given share of pixels lies, for each cut. */
export function percentiles(lightness, cuts) {
  const sorted = Uint8Array.from(lightness).sort();
  return cuts.map((cut) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * cut) / 100))]);
}

/** 0, 1 or 2 per pixel: up to the first threshold (so an even ground stays dark), above it, at or over the second. */
export function toValues(lightness, [low, high]) {
  return Uint8Array.from(lightness, (light) => (light >= high && high > low ? 2 : light > low ? 1 : 0));
}

/** The centre of visual weight: pixels weigh by how far their lightness stands from the ground, the median. */
export function weightCentre(lightness, width) {
  const [ground] = percentiles(lightness, [50]);
  let total = 0;
  let x = 0;
  let y = 0;
  lightness.forEach((light, index) => {
    const weight = Math.abs(light - ground);
    total += weight;
    x += weight * (index % width);
    y += weight * Math.floor(index / width);
  });
  return total === 0 ? { x: (width - 1) / 2, y: (lightness.length / width - 1) / 2 } : { x: x / total, y: y / total };
}

/** The connected regions of the light value, largest first, as boxes with their pixel count. */
export function lightRegions(values, width, limit = 3) {
  const height = values.length / width;
  const seen = new Uint8Array(values.length);
  const regions = [];
  for (let start = 0; start < values.length; start++) {
    if (values[start] !== 2 || seen[start]) continue;
    const stack = [start];
    seen[start] = 1;
    const box = { left: width, top: height, right: 0, bottom: 0, pixels: 0 };
    while (stack.length > 0) {
      const index = stack.pop();
      const x = index % width;
      const y = Math.floor(index / width);
      box.pixels++;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
      for (const next of [x > 0 && index - 1, x < width - 1 && index + 1, y > 0 && index - width, y < height - 1 && index + width]) {
        if (next !== false && values[next] === 2 && !seen[next]) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    regions.push(box);
  }
  return regions.sort((a, b) => b.pixels - a.pixels).slice(0, limit);
}

export function summarizeValues(lightness, width, cuts) {
  const values = toValues(lightness, percentiles(lightness, cuts));
  const height = lightness.length / width;
  const percent = (part, whole) => Math.round((part / whole) * 100);
  const light = values.reduce((sum, value) => sum + (value === 2 ? 1 : 0), 0);
  const centre = weightCentre(lightness, width);
  return {
    values,
    lightShare: percent(light, values.length),
    centre: { x: percent(centre.x, width - 1), y: percent(centre.y, height - 1) },
    centrePixel: centre,
    regions: lightRegions(values, width).map((box) => ({
      ...box,
      share: percent(box.pixels, values.length),
      at: `${percent(box.left, width)}–${percent(box.right + 1, width)}% across, ${percent(box.top, height)}–${percent(box.bottom + 1, height)}% down`,
    })),
  };
}

export function formatValues(image, output, summary) {
  const regions = summary.regions.map((region, rank) => `\n  light region ${rank + 1}: ${region.share}% of the picture, ${region.at}`);
  return `${image}\n  → ${output}\n  light value ${summary.lightShare}% · weight centre ${summary.centre.x}% across, ${summary.centre.y}% down${regions.join("")}`;
}

const SHADES = [24, 128, 240];

/** The three values as grey pixels, with the weight centre ringed and the light regions boxed in red. */
export function paintValues(summary, width) {
  const height = summary.values.length / width;
  const pixels = new Uint8Array(summary.values.length * 3);
  summary.values.forEach((value, index) => pixels.fill(SHADES[value], index * 3, index * 3 + 3));
  const red = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = (Math.round(y) * width + Math.round(x)) * 3;
    pixels[index] = 230;
    pixels[index + 1] = 40;
    pixels[index + 2] = 40;
  };
  for (const box of summary.regions) {
    for (let x = box.left; x <= box.right; x++) [box.top, box.bottom].forEach((y) => red(x, y));
    for (let y = box.top; y <= box.bottom; y++) [box.left, box.right].forEach((x) => red(x, y));
  }
  const radius = Math.max(4, Math.round(width / 80));
  for (let step = 0; step < 360; step++) {
    for (const ring of [radius, radius + 1]) {
      red(summary.centrePixel.x + ring * Math.cos((step * Math.PI) / 180), summary.centrePixel.y + ring * Math.sin((step * Math.PI) / 180));
    }
  }
  return pixels;
}

export async function readValues({ images, width, cuts }) {
  const { default: sharp } = await import("sharp");
  const results = [];
  for (const image of images) {
    const { data, info } = await sharp(image).resize({ width }).greyscale().blur(Math.max(1, width / 240)).raw().toBuffer({ resolveWithObject: true });
    const summary = summarizeValues(data, info.width, cuts);
    const values = await sharp(Buffer.from(paintValues(summary, info.width)), { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    const original = await sharp(image).resize({ width: info.width, height: info.height, fit: "fill" }).removeAlpha().png().toBuffer();
    const output = image.replace(/\.png$/i, "") + "-values.png";
    await sharp({ create: { width: info.width * 2 + 8, height: info.height, channels: 3, background: { r: 128, g: 0, b: 0 } } })
      .composite([{ input: original, left: 0, top: 0 }, { input: values, left: info.width + 8, top: 0 }])
      .png()
      .toFile(output);
    results.push({ image, output, summary });
  }
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseValuesArgs(process.argv.slice(2), { cwd: process.env.INIT_CWD ?? process.cwd() });
    for (const { image, output, summary } of await readValues(options)) console.log(formatValues(image, output, summary));
  } catch (error) {
    console.error(`[ui:values] ${error.message}`);
    process.exitCode = 1;
  }
}
