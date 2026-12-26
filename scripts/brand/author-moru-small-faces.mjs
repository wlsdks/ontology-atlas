/**
 * Writes the 32px faces of the four working states from `moru-small-faces.mjs` and the resting
 * small face the sprite build cuts. Pure pixel stamping: no resampling, no colour outside the pack.
 *
 *   node scripts/brand/author-moru-small-faces.mjs
 */
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { SMALL_FACES } from './moru-small-faces.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const ROOT = 'assets/brand/moru', SIZE = 32;
const INKS = { '#': [0x17, 0x19, 0x23], s: [0xd6, 0xd3, 0xc9], '.': [0xff, 0xf1, 0xd7], i: [0x6d, 0x73, 0xd2], m: [0x50, 0x56, 0x9c] };

/** Writes each face to `poses/` and returns its manifest entry. */
export async function authorSmallFaces() {
  const rest = await sharp(await readFile(`${ROOT}/poses/moru-compact-portrait.png`)).ensureAlpha().raw().toBuffer(), entries = {};
  for (const [state, stamps] of Object.entries(SMALL_FACES)) {
    const face = Buffer.from(rest);
    for (const { x, y, rows } of stamps) rows.forEach((row, r) => [...row].forEach((char, c) => {
      if (char === ' ') return;
      const ink = INKS[char], left = x + c, top = y + r;
      if (!ink || left < 1 || top < 1 || left >= SIZE - 1 || top >= SIZE - 1) throw new Error(`the ${state} face has no place for "${char}" at ${left},${top}`);
      face.set([...ink, 255], (top * SIZE + left) * 4);
    }));
    const path = `poses/moru-compact-${state}.png`;
    await writeFile(`${ROOT}/${path}`, await sharp(face, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png().toBuffer());
    entries[`compact-${state}`] = { path, nativeSize: SIZE, source: 'scripts/brand/moru-small-faces.mjs', cellIndex: null };
  }
  return entries;
}

if (import.meta.main) console.log(`[moru] drew ${Object.keys(await authorSmallFaces()).join(', ')}`);
