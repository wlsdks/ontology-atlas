/**
 * What Moru needs on the taskbar of Windows: the icon beside the clock, his small face with a dot for what
 * goes on, in the sizes Windows shows at 100, 125, 150 and 200 %, and the times of the sheets he plays there.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import sharp from 'sharp';

const POSES = 'assets/brand/moru/poses';
export const TASKBAR_ICONS = 'src-tauri/icons/taskbar';
const CLIP_TIMES = 'src-tauri/src/app_shell/taskbar/page/clip-times.js';
/** The sheets themselves the app takes from the catalogue. */
const CLIPS = ['heads-up', 'proud', 'cut-off', 'nod-off'];
/** As the panel over the icon marks the same. */
const DOTS = { quiet: null, working: '#8e8ce8', waiting: '#f4b731', done: '#6fbf8b', failed: '#e0685c' };
const FACES = { quiet: 'portrait', working: 'working', waiting: 'waiting', done: 'done', failed: 'failed' };
/** Of the 32px face, what is drawn on. */
const DRAWN = { left: 4, top: 4, width: 24, height: 24 };
const SIZES = [16, 20, 24, 32];
const DOT_RADII = { 16: 3, 20: 4, 24: 4.5, 32: 5.5 };

async function face(state, size) {
  const drawn = sharp(`${POSES}/moru-compact-${FACES[state]}.png`);
  if (size === 32) return drawn.png().toBuffer();
  return drawn.extract(DRAWN).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
}

/** The dot, and round it a gap in the face so that it is told from it. */
function dot(size, colour, gap) {
  const radius = DOT_RADII[size], middle = size - radius;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${middle}" cy="${middle}" r="${radius + gap}" fill="${colour}"/></svg>`);
}

/**
 * Each icon's file name and its bytes.
 * @returns {Promise<[string, Buffer][]>}
 */
export async function taskbarIcons() {
  const icons = [];
  for (const [state, colour] of Object.entries(DOTS)) for (const size of SIZES) {
    const own = await face(state, size);
    const layers = colour ? [{ input: dot(size, '#000', Math.max(1, size / 16)), blend: 'dest-out' }, { input: dot(size, colour, 0) }] : [];
    icons.push([`${state}-${size}.png`, await sharp(own).ensureAlpha().composite(layers).png().toBuffer()]);
  }
  return icons;
}

/** `peeks`: how long each cell of him looking over the taskbar shows, from `build-moru-entrances.mjs`. */
export function taskbarClipTimes(catalogue, peeks) {
  const times = { peeks, ...Object.fromEntries(CLIPS.map(id => [id, catalogue.clips[id].durationsMs])) };
  const lines = Object.entries(times).map(([id, cells]) => `  '${id}': [${cells.join(', ')}],`);
  return `/** Written by scripts/brand/build-moru-taskbar.mjs: how long each cell shows, in milliseconds. */\nexport const TIMES = {\n${lines.join('\n')}\n};\n`;
}

export async function buildMoruTaskbar(catalogue, peeks) {
  mkdirSync(TASKBAR_ICONS, { recursive: true });
  for (const [name, png] of await taskbarIcons()) writeFileSync(join(TASKBAR_ICONS, name), png);
  writeFileSync(CLIP_TIMES, taskbarClipTimes(catalogue, peeks));
}
