import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import movedModules from './moved-modules.json';

/**
 * The TypeScript modules whose work moves to Rust or duplicates a Rust crate
 * (`docs/specs/2026-11-29-app-logic-in-rust.md`, "Inventory and slices"). Every row is `deleted`, and
 * may not come back, or `stays` with the reason it is the WebView's own work; only the modules
 * named in `OPEN` still wait, and the change that moves one drops it from there.
 */

interface MovedModule {
  path: string;
  slice: number;
  verdict: 'move' | 'duplicate' | 'stays';
  deleted: boolean;
  /** Why a `stays` module is the WebView's own work. */
  reason?: string;
}

/** The modules whose slice has not landed: slice 6's layouts, and slice 4's reading of Git evidence. */
const OPEN = [
  'src/entities/knowledge-graph/lib/ontology-tree/changes/recent-changes.ts',
  'src/features/vault-ontology/model/use-map-evidence-states.ts',
  'src/features/vault-ontology/model/use-vault-doc-freshness.ts',
  'src/shared/lib/git/evidence-states.ts',
  'src/widgets/ontology-map/dial/branches/layout.ts',
  'src/widgets/ontology-map/dial/layout.ts',
  'src/widgets/ontology-map/model/dome-view/coupling/cloud-spatial-index.ts',
  'src/widgets/ontology-map/model/dome-view/coupling/cluster-volume.ts',
  'src/widgets/ontology-map/model/dome-view/coupling/coupling-cloud.ts',
  'src/widgets/ontology-map/model/dome-view/coupling/coupling-groups.ts',
  'src/widgets/ontology-map/model/dome-view/dome-seed.ts',
  'src/widgets/ontology-map/model/dome-view/model-build.ts',
  'src/widgets/ontology-map/model/dome-view/neural/neural-cells.ts',
  'src/widgets/ontology-map/model/layout/force-layout.ts',
  'src/widgets/ontology-map/model/layout/layout.ts',
];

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

  it('leaves open only the modules it names', () => {
    const open = modules.filter((module) => module.verdict !== 'stays' && !module.deleted).map((module) => module.path);
    expect(open.sort()).toEqual([...OPEN].sort());
  });

  it('never brings a deleted module back', () => {
    const returned = modules.filter((module) => module.deleted && onDisk(module)).map((module) => module.path);
    expect(returned, 'this work belongs in Rust now').toEqual([]);
  });
});
