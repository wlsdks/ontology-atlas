import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildMoruEntrances } from './build-moru-entrances.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const ROOT = 'assets/brand/moru';
const WIDE = 224, HIGH = 176;
const pixels = async (file, part) => {
  const image = sharp(file).ensureAlpha();
  return (part ? image.extract(part) : image).raw().toBuffer();
};

test('the entrances in the app are those the script draws today, at the times the app plays', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'moru-entrances-'));
  try {
    const drawn = Object.entries(await buildMoruEntrances(folder));
    const played = JSON.parse(await readFile('src-tauri/src/app_shell/tray/moru_out/clip-times.json', 'utf8'));
    assert.equal(drawn.length, 5);
    for (const [name, times] of drawn) {
      assert.deepEqual(played[name], times, `${name} plays at other times`);
      assert.ok((await pixels(join(folder, `moru-${name}.png`))).equals(await pixels(`${ROOT}/entrances/moru-${name}.png`)), `${name} was not exported`);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('each entrance ends on the pose from which every other act goes on', async () => {
  const still = await pixels(`${ROOT}/sprites/128/authored/moru-picked-up.png`, { left: 22 * 128, top: 0, width: 128, height: 128 });
  for (const name of ['tears', 'knocks', 'peeks', 'floats', 'box']) {
    const file = `${ROOT}/entrances/moru-${name}.png`, { width, height } = await sharp(file).metadata();
    assert.equal(height, HIGH);
    const last = await pixels(file, { left: width - WIDE, top: 0, width: WIDE, height: HIGH });
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
      const own = x >= 48 && x < 176 && y >= 48 && ((y - 48) * 128 + x - 48) * 4, at = (y * WIDE + x) * 4;
      // Half clear is his shadow, which the app draws itself once he stands.
      const shown = last[at + 3] === 255 ? last.readUInt32BE(at) : 0, wanted = own !== false && still[own + 3] === 255 ? still.readUInt32BE(own) : 0;
      assert.equal(shown, wanted, `${name} ends on another pose at ${x},${y}`);
    }
  }
});
