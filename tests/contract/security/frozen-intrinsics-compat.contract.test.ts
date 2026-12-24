import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { applyFrozenIntrinsicsRewrite, FROZEN_INTRINSICS_REWRITES } from '../../../scripts/vite/frozen-intrinsics-compat.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const tauriConfig = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')) as {
  app: { security: { freezePrototype?: boolean } };
};

/** Imports a module in a fresh Node process whose prototypes are frozen as the desktop window freezes them. */
function loadsWithFrozenPrototypes(code: string): { ok: boolean; output: string } {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'frozen-intrinsics-'));
  const file = path.join(folder, 'module.mjs');
  fs.writeFileSync(file, code);
  const script = `for (const c of [Object, Function, Array, String, Number, Boolean, Symbol, Error, RegExp, Date, Map, Set, Promise]) Object.freeze(c.prototype);
import(${JSON.stringify(pathToFileURL(file).href)}).then(() => console.log('loaded'), (error) => { console.log(String(error)); process.exit(1); });`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  fs.rmSync(folder, { recursive: true, force: true });
  return { ok: run.status === 0, output: `${run.stdout}${run.stderr}` };
}

describe('frozen-intrinsics rewrites', () => {
  it('keeps the desktop window freezing built-in prototypes', () => {
    expect(tauriConfig.app.security.freezePrototype).toBe(true);
  });

  it.each(FROZEN_INTRINSICS_REWRITES.map((rewrite) => [rewrite.file]))('%s fails to load frozen as shipped and loads once rewritten', (file) => {
    const modulePath = path.join(root, 'node_modules', file);
    const shipped = fs.readFileSync(modulePath, 'utf8');

    const before = loadsWithFrozenPrototypes(shipped);
    expect(before.ok, before.output).toBe(false);

    const after = loadsWithFrozenPrototypes(applyFrozenIntrinsicsRewrite(shipped, modulePath)!);
    expect(after.ok, after.output).toBe(true);
  });

  const terminalPackages = fs.readdirSync(path.join(root, 'node_modules/@xterm'));
  it.each(terminalPackages)('@xterm/%s loads in the desktop window', (name) => {
    const modulePath = path.join(root, 'node_modules/@xterm', name, 'lib', `${name}.mjs`);
    const shipped = fs.readFileSync(modulePath, 'utf8');
    const loaded = loadsWithFrozenPrototypes(applyFrozenIntrinsicsRewrite(shipped, modulePath) ?? shipped);
    expect(loaded.ok, loaded.output).toBe(true);
  });

  it('refuses a module whose text no longer holds the rewrite exactly once', () => {
    const [rewrite] = FROZEN_INTRINSICS_REWRITES;
    const id = `/node_modules${rewrite!.file}`;
    expect(() => applyFrozenIntrinsicsRewrite('export {};', id)).toThrow(/exactly once, found 0/);
    expect(() => applyFrozenIntrinsicsRewrite(`${rewrite!.from}${rewrite!.from}`, id)).toThrow(/exactly once, found 2/);
  });

  it('leaves every other module untouched', () => {
    expect(applyFrozenIntrinsicsRewrite('o.toString=s;', '/node_modules/other/index.mjs')).toBeNull();
  });
});
