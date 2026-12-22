import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CAST, CAST_PINK, CAST_ROWS, castPoses, castSources, drawCast, recoloured } from './build-moru-cast.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const MORU = ['171923', '17192d', '50569c', '6d73d2', '555451', '777572', '99968f', 'aaa9a5', 'b8b4aa', '9399e5'];
/** The poses are cut and cleaned once, and the cast drawn once over them, when a test first asks. */
let cut, cast;
const sources = () => cut ??= castSources();
const drawn = async () => cast ??= drawCast(await sources());
const hexes = data => { const found = new Set(); for (let p = 0; p < data.length; p += 4) if (data[p + 3]) found.add(data.readUIntBE(p, 3)); return new Set([...found].map(colour => colour.toString(16).padStart(6, '0'))); };
const outside = (data, character) => [...hexes(data)].filter(hex => !MORU.includes(hex) && hex !== CAST_PINK && hex !== CAST[character].body && hex !== CAST[character].belly);
const raw = input => sharp(input).ensureAlpha().raw().toBuffer();

test('the grey row a character is drawn over is the catalogue\'s own', async () => {
  const strips = new Map((await drawn()).map(({ row, grey }) => [row, grey]));
  assert.equal(strips.size, Object.keys(CAST_ROWS).length);
  for (const [row, clip] of Object.entries(CAST_ROWS)) {
    assert.ok(strips.get(row).equals(await raw(`assets/brand/moru/sprites/128/authored/moru-${clip}.png`)), `${row} is not the catalogue's ${clip}`);
  }
});

test('a cast row holds only Moru\'s ink and its own pair, and an undressed character is the grey row recoloured', async () => {
  for (const { row, character, grey, data } of await drawn()) {
    assert.deepEqual(outside(data, character), [], `${row} for ${character} holds colours outside its palette`);
    if (CAST[character].pieces.length === 0) assert.ok(data.equals(recoloured(grey, CAST[character])), `${row} for ${character} changed a pose`);
  }
});

test('the 64px poses come from the catalogue reducer with exact ink and no stray colour', async () => {
  const { rows, rest } = await sources();
  for (const row of ['waiting', 'galumph-left']) {
    const pack = await raw(`assets/brand/moru/sprites/64/authored/moru-${CAST_ROWS[row]}.png`);
    for (const character of Object.keys(CAST)) {
      const poses = castPoses(rows[row].work, rows[row].plain, rest, character, 64);
      for (const [i, pose] of poses.entries()) {
        assert.deepEqual(outside(pose, character), [], `${row} ${character} pose ${i + 1} at 64px`);
        assert.ok(hexes(pose).has('17192d'), `${row} ${character} pose ${i + 1} lost its outline ink`);
        if (CAST[character].pieces.length) continue;
        const cell = Buffer.alloc(64 * 64 * 4), width = 64 * poses.length;
        for (let y = 0; y < 64; y++) pack.copy(cell, y * 256, (y * width + i * 64) * 4, (y * width + i * 64 + 64) * 4);
        assert.ok(pose.equals(recoloured(cell, CAST[character])), `${row} ${character} pose ${i + 1} differs from the shipped 64px pose`);
      }
    }
  }
});

/** Pixels in one pose that differ from the grey pose in the character's palette: its head piece, where it wears one. */
const PIECE_FLOOR = 100;

test('a character with a head piece wears it in every pose of every row', async () => {
  for (const { row, character, grey, data, width } of await drawn()) {
    const look = CAST[character], bare = recoloured(grey, look);
    if (look.pieces.length === 0) continue;
    for (let frame = 0; frame < width / 128; frame++) {
      let worn = 0;
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const p = (y * width + frame * 128 + x) * 4;
        if (data[p + 3] && data.readUInt32BE(p) !== bare.readUInt32BE(p)) worn++;
      }
      assert.ok(worn >= PIECE_FLOOR, `${row} for ${character} pose ${frame + 1} shows ${worn} piece pixels`);
    }
  }
});

test('a character with no head piece has a body colour far enough from the grey to tell apart', () => {
  const chroma = hex => { const c = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c); };
  for (const [character, look] of Object.entries(CAST)) {
    if (look.pieces.length === 0) assert.ok(chroma(look.body) >= 40, `${character}'s body ${look.body} reads as grey under a room's light`);
  }
});
