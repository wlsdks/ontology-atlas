/** Export the decorative companion from retained native-resolution catalogue frames. */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { buildMoruEntrances } from './build-moru-entrances.mjs';
import { buildMoruTaskbar } from './build-moru-taskbar.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

/** Runtime row name → catalogue clip for every native 128px row the app plays. A clip no screen plays stays in the catalogue, unshipped. */
export const NATIVE_ROWS = {
  waiting: 'blink', compile: 'source-read', greeting: 'wave', curious: 'tilt',
  think: 'thinking', pondering: 'pondering', read: 'source-read', search: 'search', compare: 'compare',
  write: 'save', code: 'laptop-code', 'flipper-groove': 'flipper-groove', success: 'dance',
};

/** The clips the standing figure and his flight play, each at both sizes he can stand in. */
const FIGURE_CLIPS = [
  'blink', 'desk-type', 'heads-up', 'await-permission', 'reply-ready', 'cut-off', 'picked-up', 'monitor-read', 'nod-off', 'glide', 'galumph-left',
  'giggle', 'thanks', 'proud', 'tail', 'stretch',
];
/** What he does on the Mac's screen. The app takes the sheets themselves from the catalogue. */
const SCREEN_CLIPS = [
  'picked-up', 'galumph-left', 'knock', 'plead', 'angry', 'sulk', 'tearful', 'proud', 'thanks', 'hop-out',
  'look-at-me', 'giggle', 'twirl', 'ball-bounce', 'serenade', 'fish-magic', 'big-sneeze', 'hide-peek',
  'ask-leave', 'puzzled', 'weighed-down', 'overheated', 'racing', 'boxed-in', 'clash', 'low-battery', 'recharged',
  'gear-stuck', 'map-inspect', 'letter', 'parcel', 'sweep', 'startled', 'siren-run', 'hand-fan', 'ice-cube', 'nod-off',
  'merge-cheer', 'dance', 'flipper-groove', 'somersault',
];
const FIGURE_FACES = ['portrait', 'working', 'waiting', 'done', 'failed'];

export async function buildMoruCompanion() {
  const root = 'assets/brand/moru';
  const catalogue = JSON.parse(await readFile(`${root}/moru.json`, 'utf8'));
  await exportSheet('moru-companion', ['wave', 'blink', 'tilt', 'hop', 'folder-open', 'folder-peek', 'soft-bow', 'pup-peek'], catalogue, root);
  await exportSheet('moru-reactions', ['shy', 'clap', 'dance', 'thinking', 'pondering', 'hearts', 'laugh', 'flipper-groove', 'soft-bow', 'flipper-five', 'hat-tip', 'nose-balance', 'pup-peek', 'heart-gift', 'magic-fish', 'star-sneeze', 'bubble-chase', 'sing'], catalogue, root);
  // Large pending fallbacks need native 128px source pixels, not an enlarged 64px export.
  for (const [state, id] of Object.entries(NATIVE_ROWS)) {
    await writeFile(`public/brand/mascot-${state}-row-128.png`, await readFile(`${root}/${catalogue.clips[id].sprite}`));
  }
  await exportFigure(catalogue, root);
  const times = Object.fromEntries(SCREEN_CLIPS.map(id => [id, catalogue.clips[id].durationsMs]));
  const entrances = await buildMoruEntrances();
  await writeFile('src-tauri/src/app_shell/tray/moru_out/clip-times.json', JSON.stringify({ ...times, ...entrances }, null, 2) + '\n');
  await buildMoruTaskbar(catalogue, entrances.peeks);
}

async function exportFigure(catalogue, root) {
  const folder = 'public/brand/moru-figure', durations = {};
  await mkdir(folder, { recursive: true });
  for (const id of FIGURE_CLIPS) {
    const clip = catalogue.clips[id];
    durations[id] = clip.durationsMs;
    await writeFile(`${folder}/${id}-128.png`, await readFile(`${root}/${clip.sprite}`));
    await writeFile(`${folder}/${id}-64.png`, await readFile(`${root}/${clip.sprite64}`));
  }
  for (const face of FIGURE_FACES) {
    await writeFile(`${folder}/face-${face}-32.png`, await readFile(`${root}/${catalogue.poses[`compact-${face}`].path}`));
  }
  await writeFile('src/features/moru/model/figure-clips.json', JSON.stringify(durations, null, 2) + '\n');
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
