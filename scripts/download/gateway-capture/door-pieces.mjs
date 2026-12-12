// Turns a door's two shots into what the Overview plays: the plan's pieces are read by the page from
// the two committed pictures (after and before), so nothing is cut into files; this checks the two
// shots differ only inside those pieces, samples the panel's ground for the plate, and writes the
// pieces into `src/views/download/model/door-pieces.json`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import { REPO } from "./capture-context.mjs";

const DOOR_PIECES_FILE = path.join(REPO, "src/views/download/model/door-pieces.json");
/** A channel step two shots of one unchanged screen stay under (text and canvas anti-aliasing). */
const CHANGED_STEP = 40;
/** Changed pixels a shot may keep outside every piece before the plan is called incomplete. */
const STRAY_PIXELS_MAX = 24;
const SCALE = 2;

/** The rects every piece reads or covers, the plate's included, in device pixels. */
function coveredRects(plan) {
  const rects = plan.pieces.flatMap((piece) => [piece.src, piece.at, { ...piece.at, y: piece.at.y - piece.move, h: piece.at.h + piece.move }]);
  if (plan.plate) rects.push(plan.plate);
  return rects.map((rect) => ({
    left: Math.floor(rect.x * SCALE) - 1,
    top: Math.floor(rect.y * SCALE) - 1,
    right: Math.ceil((rect.x + rect.w) * SCALE) + 1,
    bottom: Math.ceil((rect.y + rect.h) * SCALE) + 1,
  }));
}

/**
 * The changed pixels of two equal-sized RGBA buffers that lie outside every rect, and their box.
 * O(width × height × rects).
 */
export function strayChanges(before, after, width, height, rects) {
  let count = 0;
  const mask = Buffer.alloc(width * height);
  const box = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = 0; y < height; y += 1) {
    const rows = rects.filter((rect) => y >= rect.top && y < rect.bottom);
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const step = Math.max(Math.abs(before[at] - after[at]), Math.abs(before[at + 1] - after[at + 1]), Math.abs(before[at + 2] - after[at + 2]));
      if (step < CHANGED_STEP) continue;
      if (rows.some((rect) => x >= rect.left && x < rect.right)) continue;
      count += 1;
      mask[y * width + x] = 255;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x + 1);
      box.bottom = Math.max(box.bottom, y + 1);
    }
  }
  return { count, box, mask };
}

const raw = (png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

/** The plate's ink: the median of a small patch of the panel's ground just inside the plate's corner. */
async function plateInk(afterPng, plate) {
  const patch = await sharp(afterPng)
    .extract({ left: Math.round((plate.x + 2) * SCALE), top: Math.round((plate.y + 2) * SCALE), width: 6, height: 6 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channel = (offset) => {
    const values = [];
    for (let at = offset; at < patch.data.length; at += patch.info.channels) values.push(patch.data[at]);
    return values.sort((a, b) => a - b)[values.length >> 1];
  };
  const hex = (value) => value.toString(16).padStart(2, "0");
  return `#${hex(channel(0))}${hex(channel(1))}${hex(channel(2))}`;
}

/**
 * Checks the plan against the two shots and records it under `key` (`<file>.<locale>`). Fails when the shots differ outside the plan: a change the door would
 * snap instead of play.
 */
export async function recordDoorPieces({ key, door, beforePng, afterPng, plan, strayFile }) {
  const [before, after] = await Promise.all([raw(beforePng), raw(afterPng)]);
  if (before.info.width !== after.info.width || before.info.height !== after.info.height) throw new Error(`${key}: the two shots differ in size`);
  const stray = strayChanges(before.data, after.data, after.info.width, after.info.height, coveredRects(plan));
  if (stray.count > STRAY_PIXELS_MAX) {
    await sharp(stray.mask, { raw: { width: after.info.width, height: after.info.height, channels: 1 } }).png().toFile(strayFile);
    writeFileSync(strayFile.replace(/\.png$/, ".plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
    throw new Error(`${key}: ${stray.count} pixels change outside every piece, within ${JSON.stringify(stray.box)} (device pixels; drawn in ${strayFile}, the plan beside it)`);
  }
  const plate = plan.plate ? { ...plan.plate, ink: await plateInk(afterPng, plan.plate) } : null;
  const recorded = existsSync(DOOR_PIECES_FILE) ? JSON.parse(readFileSync(DOOR_PIECES_FILE, "utf8")) : {};
  recorded[key] = { door, insert: plan.insert, figuresAt: plan.figuresAt, plate, pieces: plan.pieces };
  const sorted = Object.fromEntries(Object.keys(recorded).sort().map((name) => [name, recorded[name]]));
  writeFileSync(DOOR_PIECES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  return stray.count;
}
