import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import movedModules from './moved-modules.json';

/**
 * The TypeScript modules whose work moves to Rust or duplicates a Rust crate
 * (`docs/specs/2026-11-29-app-logic-in-rust.md`, "Inventory and slices"). Every row is `deleted`, and
 * may not come back, or `stays` with the reason it is the WebView's own work.
 */

interface MovedModule {
  path: string;
  slice: number;
  verdict: 'move' | 'duplicate' | 'stays';
  deleted: boolean;
  /** Why a `stays` module is the WebView's own work. */
  reason?: string;
}

const sourceRoot = join(import.meta.dirname, '..', '..', '..', '..', 'src');
const modules = movedModules.modules as MovedModule[];
const onDisk = (module: MovedModule) => existsSync(join(sourceRoot, module.path.slice('src/'.length)));

describe('modules moving to Rust', () => {
  it('marks a module deleted in the change that deletes it', () => {
    const goneButListed = modules.filter((module) => !module.deleted && !onDisk(module)).map((module) => module.path);
    expect(goneButListed, 'set `deleted: true` for these in moved-modules.json').toEqual([]);
  });

  it('never brings a deleted module back', () => {
    const returned = modules.filter((module) => module.deleted && onDisk(module)).map((module) => module.path);
    expect(returned, 'this work belongs in Rust now').toEqual([]);
  });
});
