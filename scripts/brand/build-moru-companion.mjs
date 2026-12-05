/** Export the decorative companion from retained native-resolution catalogue frames. */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

/** Runtime row name → catalogue clip for every native 128px row the app plays. */
export const NATIVE_ROWS = {
  waiting: 'blink', connect: 'connect', compile: 'source-read', greeting: 'wave', curious: 'tilt',
  think: 'thinking', pondering: 'pondering', read: 'source-read', 'follow-link': 'follow-link', search: 'search', compare: 'compare',
  write: 'save', 'folder-open': 'folder-open', code: 'laptop-code',
  'flipper-groove': 'flipper-groove', 'magic-fish': 'magic-fish', sing: 'sing', hearts: 'hearts',
  success: 'dance', clap: 'clap', hop: 'hop',
  'await-permission': 'await-permission', uncertain: 'uncertain', 'tail-wag': 'tail', stop: 'stop',
  'monitor-read': 'monitor-read', 'desk-type': 'desk-type', 'nod-off': 'nod-off', 'heads-up': 'heads-up', sigh: 'sigh',
  'crate-send': 'crate-send', 'lever-pull': 'lever-pull', 'merge-cheer': 'merge-cheer', galumph: 'galumph', 'galumph-left': 'galumph-left', 'settle-in': 'settle-in',
  'notepad-jot': 'notepad-jot', 'two-sheets': 'two-sheets', 'pin-note': 'pin-note', 'board-point': 'board-point',
};

export async function buildMoruCompanion() {
  const root = 'assets/brand/moru';
  const catalogue = JSON.parse(await readFile(`${root}/moru.json`, 'utf8'));
  await exportSheet('moru-companion', ['wave', 'blink', 'tilt', 'hop', 'folder-open', 'folder-peek', 'soft-bow', 'pup-peek'], catalogue, root);
  await exportSheet('moru-reactions', ['shy', 'clap', 'dance', 'thinking', 'pondering', 'hearts', 'laugh', 'flipper-groove', 'soft-bow', 'flipper-five', 'hat-tip', 'nose-balance', 'pup-peek', 'heart-gift', 'magic-fish', 'star-sneeze', 'bubble-chase', 'sing'], catalogue, root);
  // Large pending fallbacks need native 128px source pixels, not an enlarged 64px export.
  // The chat's work stage chooses acts per observed kind of work and folder, walks between them and celebrates once.
  for (const [state, id] of Object.entries(NATIVE_ROWS)) {
    await writeFile(`public/brand/mascot-${state}-row-128.png`, await readFile(`${root}/${catalogue.clips[id].sprite}`));
  }
  await writeNativeRows(catalogue, root);
}

/** Rows that carry Moru along a floor: the stage moves their cell, so it needs where each pose touches the floor. */
const TRAVEL_ROWS = ['galumph', 'galumph-left'];

/**
 * Each native row's pose times, and for a travel row the outermost floor contacts of every pose,
 * `[rearmost left, rearmost right, foremost left, foremost right]` in exported pixels, so the stage
 * can move the cell by whole pixels while one contact stays planted. O(rows × cells × cell²).
 */
async function writeNativeRows(catalogue, root) {
  const cell = catalogue.nativeCell, durationsMs = {}, floor = {};
  for (const [state, id] of Object.entries(NATIVE_ROWS)) durationsMs[state] = catalogue.clips[id].durationsMs;
  for (const state of TRAVEL_ROWS) {
    const clip = catalogue.clips[NATIVE_ROWS[state]];
    const { data, info } = await sharp(`${root}/${clip.sprite}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const opaque = (frame, x, y) => data[(y * info.width + frame * cell + x) * 4 + 3] > 0;
    floor[state] = Array.from({ length: clip.frames }, (_, frame) => {
      let line = cell - 1;
      while (line > 0 && !Array.from({ length: cell }, (_, x) => x).some(x => opaque(frame, x, line))) line--;
      const runs = [];
      for (let x = 0; x < cell; x++) {
        if (!opaque(frame, x, line)) continue;
        if (runs.length && runs.at(-1)[1] === x - 1) runs.at(-1)[1] = x; else runs.push([x, x]);
      }
      if (runs.length < 2) throw new Error(`${state} pose ${frame + 1} stands on fewer than two floor contacts`);
      return [...runs[0], ...runs.at(-1)];
    });
  }
  await writeFile('src/shared/ui/marks/moru/moru-native-rows.json', JSON.stringify({ cell, durationsMs, floor }) + '\n');
}

async function exportSheet(name, sequence, catalogue, root) {
  const cell = catalogue.nativeCell, columns = 32;
  let frame = 0;
  const layers = [], clips = {};
  for (const id of sequence) {
    const clip = catalogue.clips[id];
    const strip = sharp(`${root}/${clip.sprite}`);
    for (let i = 0; i < clip.frames; i++) {
      const index = frame + i;
      layers.push({ input: await strip.clone().extract({ left: i * cell, top: 0, width: cell, height: cell }).png().toBuffer(), left: index % columns * cell, top: Math.floor(index / columns) * cell });
    }
    clips[id] = { firstFrame: frame, durationsMs: clip.durationsMs };
    frame += clip.frames;
  }
  const rows = Math.ceil(frame / columns);
  const sprite = await sharp({ create: { width: columns * cell, height: rows * cell, channels: 4, background: '#00000000' } }).composite(layers).png().toBuffer();
  await writeFile(`public/brand/${name}.png`, sprite);
  const digest = createHash('sha256').update(sprite).digest('hex').slice(0, 12);
  await writeFile(`src/shared/ui/marks/moru/${name}.json`, JSON.stringify({ cell, columns, rows, frames: frame, digest, clips }, null, 2) + '\n');
}
