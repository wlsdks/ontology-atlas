import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { deriveOntologyFromVault, deriveProjectsFromVault, vaultValidationSummary, type VaultManifest } from '@/entities/docs-vault';
import { computeAdaptiveRecentChanges, computeOntologyChangeset, computeVaultHealth } from '@/entities/knowledge-graph';
import { snapshotOntology, type OntologySnapshot } from '@/entities/knowledge-graph/lib/ontology-tree/changes/ontology-changeset';
import { derivationToInsight } from '@/features/vault-ontology/model/use-ontology-insight';
import { manifestToConceptFacts } from '@/features/vault-ontology/model/use-vault-concept-facts';
import { manifestToFreshnessIndex } from '@/features/vault-ontology/model/use-vault-doc-freshness';
import { vaultValidationCounts } from '@/widgets/app-settings-menu/model/vault-validation-counts';
import { followVaultEdits, VAULT_EDIT_OPERATIONS, type VaultEditStep } from '../../../../tests/helpers/vault-edit-sequence';
import { buildOntologyMapGraph } from '../lib/map-canvas/map-adapter';
import { deriveDustySlugs } from '../lib/map-canvas/topology-dusty';

const FILES = 60;
const STEPS = 200;
const SEEDS = Array.from({ length: 20 }, (_, at) => at + 1);
/** Small folders share names more: here a document falls back to an id another document holds. */
const CROWDED = [
  { seed: 9002, files: 25, steps: 360 },
  { seed: 30004, files: 12, steps: 470 },
];
const LOCALE = 'en';

/** The changed set is measured against the folder as it was first opened. */
type Baseline = OntologySnapshot | null;

/** Every result the screens derive from one manifest, in the order the app derives them. */
function derivedFrom(manifest: VaultManifest, baseline: Baseline, nowMs: number) {
  const { generatedAt: _generatedAt, ...folder } = manifest;
  void _generatedAt;
  const graph = deriveOntologyFromVault(manifest);
  const screenGraph = derivationToInsight(graph, LOCALE);
  const fileDates = manifestToFreshnessIndex(manifest);
  const changes = computeOntologyChangeset(baseline, screenGraph.nodes, screenGraph.edges);
  const dusty = deriveDustySlugs(screenGraph.nodes, fileDates, nowMs);
  return {
    folder,
    graph,
    screenGraph,
    projects: deriveProjectsFromVault(manifest),
    validation: vaultValidationSummary(manifest),
    validationCounts: vaultValidationCounts(manifest),
    health: computeVaultHealth(manifest.docs),
    conceptFacts: manifestToConceptFacts(manifest),
    fileDates,
    changes,
    dusty,
    recent: computeAdaptiveRecentChanges(screenGraph.nodes, fileDates, nowMs),
    map: buildOntologyMapGraph(screenGraph.nodes, screenGraph.edges, {
      changedSlugs: changes.touchedNodeIds,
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

async function openedAs(step: VaultEditStep): Promise<OntologySnapshot> {
  const opened = derivationToInsight(deriveOntologyFromVault(await step.fullManifest()), LOCALE);
  return snapshotOntology(opened.nodes, opened.edges, step.nowMs);
}

describe('one change equals a full recompute', () => {
  it.each(SEEDS)('after every step of random edit sequence %i', async (seed) => {
    let baseline: Baseline = null;
    const drawn = new Set<string>();
    const seen = { applied: 0, dusty: 0, changed: 0, conflicts: 0 };
    await followVaultEdits({ seed, files: FILES, steps: STEPS }, async (step) => {
      baseline ??= await openedAs(step);
      const followed = derivedFrom(step.manifest, baseline, step.nowMs);
      expectEqualResults(followed, derivedFrom(await step.fullManifest(), baseline, step.nowMs));
      for (const operation of step.operations) drawn.add(operation);
      if (step.outcome === 'applied') seen.applied += 1;
      seen.dusty += followed.dusty.size;
      seen.changed += followed.changes.touchedNodeIds.size;
      if (followed.validation.issuesBySlug.some((row) => row.issues.some((issue) => issue.code === 'duplicate-uid'))) seen.conflicts += 1;
    });
    // The sequence reached what it claims to cover: every operation, in place, with non-empty sets.
    expect([...drawn].sort()).toEqual([...VAULT_EDIT_OPERATIONS].sort());
    expect(seen.applied).toBeGreaterThan(STEPS * 0.9);
    expect(Math.min(seen.dusty, seen.changed, seen.conflicts)).toBeGreaterThan(0);
  });

  it.each(CROWDED)('where a fallback id is taken: $files files, sequence $seed', async ({ seed, files, steps }) => {
    let baseline: Baseline = null;
    await followVaultEdits({ seed, files, steps }, async (step) => {
      baseline ??= await openedAs(step);
      const full = await step.fullManifest();
      expectEqualResults(derivedFrom(step.manifest, baseline, step.nowMs), derivedFrom(full, baseline, step.nowMs));
    });
  });
});
