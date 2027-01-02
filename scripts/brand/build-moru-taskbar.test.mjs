import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { TASKBAR_ICONS, taskbarClipTimes, taskbarIcons } from './build-moru-taskbar.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const pixels = (image) => sharp(image).ensureAlpha().raw().toBuffer();

test('the icons beside the clock are those the script draws today, and no two states look the same', async () => {
  const bySize = new Map();
  for (const [name, png] of await taskbarIcons()) {
    const drawn = await pixels(png);
    assert.ok(drawn.equals(await pixels(await readFile(`${TASKBAR_ICONS}/${name}`))), `${name} was not exported`);
    const size = name.match(/\d+/)[0], others = bySize.get(size) ?? [];
    assert.ok(others.every((other) => !other.equals(drawn)), `${name} looks as another state does`);
    bySize.set(size, [...others, drawn]);
  }
  assert.equal(bySize.size, 4);
});

test('the page plays each sheet at the times of the catalogue', async () => {
  const catalogue = JSON.parse(await readFile('assets/brand/moru/moru.json', 'utf8'));
  const { peeks } = JSON.parse(await readFile('src-tauri/src/app_shell/tray/moru_out/clip-times.json', 'utf8'));
  const exported = await readFile('src-tauri/src/app_shell/taskbar/page/clip-times.js', 'utf8');
  assert.equal(exported, taskbarClipTimes(catalogue, peeks));
});
