import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { vaultValidationSummary } from '@/entities/docs-vault';
import type { FolderMirror } from '@/entities/vault-session/model/held-folder/folder-mirror';
import { computeAdaptiveRecentChanges } from '@/entities/knowledge-graph';
import { derivationToInsight } from '@/features/vault-ontology/model/use-ontology-insight';
import { manifestToConceptFacts } from '@/features/vault-ontology/model/use-vault-concept-facts';
import { manifestToFreshnessIndex } from '@/features/vault-ontology/model/use-vault-doc-freshness';
import type { ChangeBaseline } from '@/shared/lib/open-vault/graph-protocol';
import { vaultValidationCounts } from '@/widgets/app-settings-menu/model/vault-validation-counts';
import { changesThroughRust } from '../../../../tests/helpers/graph-answers-through-rust';
import { followVaultEdits, VAULT_EDIT_OPERATIONS, type VaultEditStep } from '../../../../tests/helpers/vault-edit-sequence';
import { buildOntologyMapGraph } from '../lib/map-canvas/map-adapter';
import { deriveDustySlugs } from '../lib/map-canvas/topology-dusty';

const FILES = 60;
const STEPS = 60;
const SEEDS = Array.from({ length: 4 }, (_, at) => at + 1);
/** Small folders share names more: here a document falls back to an id another document holds. */
const CROWDED = [
  { seed: 9002, files: 25, steps: 120 },
  { seed: 30004, files: 12, steps: 120 },
];
const LOCALE = 'en';

/** The concepts Rust says changed since the folder was first opened. */
async function changedSinceOpened(step: VaultEditStep, baseline: ChangeBaseline): Promise<ReadonlySet<string>> {
  return new Set((await changesThroughRust(step.identity, { ask: 'compare', baseline })).changes.touched);
}

/** Every result the screens read of one folder Rust sent, in the order the app makes them. */
function derivedFrom({ manifest, ontology: graph, projects }: FolderMirror, changedSlugs: ReadonlySet<string>, nowMs: number) {
  const { generatedAt: _generatedAt, ...folder } = manifest;
  void _generatedAt;
  const screenGraph = derivationToInsight(graph, LOCALE);
  const fileDates = manifestToFreshnessIndex(manifest);
  const dusty = deriveDustySlugs(screenGraph.nodes, fileDates, nowMs);
  return {
    folder,
    graph,
    screenGraph,
    projects,
    validation: vaultValidationSummary(manifest),
    validationCounts: vaultValidationCounts(manifest),
    conceptFacts: manifestToConceptFacts(manifest),
    fileDates,
    dusty,
    recent: computeAdaptiveRecentChanges(screenGraph.nodes, fileDates, nowMs),
    map: buildOntologyMapGraph(screenGraph.nodes, screenGraph.edges, {
      changedSlugs,
      dustySlugs: dusty,
    }),
  };
}

type Derived = ReturnType<typeof derivedFrom>;

function expectEqualResults(followed: Derived, full: Derived): void {
  for (const result of Object.keys(full) as Array<keyof Derived>) {
    // `toEqual` walks these objects far slower, so it runs only to print what differs.
    if (isDeepStrictEqual(followed[result], full[result])) continue;
    expect(followed[result], `${result} differs from a full recompute`).toStrictEqual(full[result]);
    throw new Error(`${result} differs from a full recompute`);
  }
}

const openedAs = async (step: VaultEditStep) => (await changesThroughRust(step.identity, { ask: 'mark', takenAt: step.nowMs })).baseline;

describe('one change equals a full recompute', () => {
  it.each(SEEDS)('after every step of random edit sequence %i', async (seed) => {
    let baseline: ChangeBaseline | null = null;
    const drawn = new Set<string>();
    const seen = { applied: 0, dusty: 0, changed: 0, conflicts: 0 };
    await followVaultEdits({ seed, files: FILES, steps: STEPS }, async (step) => {
      baseline ??= await openedAs(step);
      const changed = await changedSinceOpened(step, baseline);
      const followed = derivedFrom(step.mirror, changed, step.nowMs);
      expectEqualResults(followed, derivedFrom(await step.fullMirror(), changed, step.nowMs));
      for (const operation of step.operations) drawn.add(operation);
      if (step.outcome === 'applied') seen.applied += 1;
      seen.dusty += followed.dusty.size;
      seen.changed += changed.size;
      if (followed.validation.issuesBySlug.some((row) => row.issues.some((issue) => issue.code === 'duplicate-uid'))) seen.conflicts += 1;
    });
    // The sequence reached what it claims to cover: every operation, in place, with non-empty sets.
    expect([...drawn].sort()).toEqual([...VAULT_EDIT_OPERATIONS].sort());
    expect(seen.applied).toBeGreaterThan(STEPS * 0.9);
    expect(Math.min(seen.dusty, seen.changed, seen.conflicts)).toBeGreaterThan(0);
  });

  it.each(CROWDED)('where a fallback id is taken: $files files, sequence $seed', async ({ seed, files, steps }) => {
    let baseline: ChangeBaseline | null = null;
    await followVaultEdits({ seed, files, steps }, async (step) => {
      baseline ??= await openedAs(step);
      const changed = await changedSinceOpened(step, baseline);
      const full = await step.fullMirror();
      expectEqualResults(derivedFrom(step.mirror, changed, step.nowMs), derivedFrom(full, changed, step.nowMs));
    });
  });
});
