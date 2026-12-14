import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import movedModules from './moved-modules.json';

/**
 * The TypeScript modules whose work moves to Rust or duplicates a Rust crate
 * (`docs/specs/2026-11-29-app-logic-in-rust.md`, "Inventory and slices"). A ratchet: a module
 * still listed as present may be deleted, and the slice that deletes it marks it `deleted`; a
 * module marked `deleted` may not come back. A module that turns out to be view work is re-filed as
 * `stays` with the reason, so the move is done when every row is deleted or says why it is not.
 */

interface MovedModule {
  path: string;
  slice: number;
  verdict: 'move' | 'duplicate' | 'stays';
  deleted: boolean;
  /** Why a `stays` module is the WebView's own work. */
  reason?: string;
}

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const modules = movedModules.modules as MovedModule[];
const onDisk = (module: MovedModule) => existsSync(join(repoRoot, module.path));

describe('modules moving to Rust', () => {
  it('lists each module once, with its slice and verdict', () => {
    expect(new Set(modules.map((module) => module.path)).size).toBe(modules.length);
    expect(modules.length).toBe(154);
    for (const module of modules) {
      expect(module.path, module.path).toMatch(/^src\/.+\.ts$/);
      expect([1, 2, 3, 4, 5, 6], module.path).toContain(module.slice);
      expect(['move', 'duplicate', 'stays'], module.path).toContain(module.verdict);
    }
  });

  it('gives a reason for each module that stays, and only for those', () => {
    const wrong = modules.filter((module) => (module.verdict === 'stays') !== Boolean(module.reason?.trim()) || (module.verdict === 'stays' && module.deleted));
    expect(wrong.map((module) => module.path)).toEqual([]);
  });

  it('marks a module deleted in the change that deletes it', () => {
    const goneButListed = modules.filter((module) => !module.deleted && !onDisk(module)).map((module) => module.path);
    expect(goneButListed, 'set `deleted: true` for these in moved-modules.json').toEqual([]);
  });

  it('never brings a deleted module back', () => {
    const returned = modules.filter((module) => module.deleted && onDisk(module)).map((module) => module.path);
    expect(returned, 'this work belongs in Rust now').toEqual([]);
  });
});
