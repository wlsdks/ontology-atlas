// @vitest-environment node
import { expect, it } from 'vitest';
import { deriveOntologyFromVault, deriveProjectsFromVault, vaultValidationSummary, type VaultManifest, type VaultOntologyDerivation } from '@/entities/docs-vault';
import { applyVaultChanges } from '@/entities/docs-vault/lib/local-manifest/apply-vault-changes';
import { buildLocalManifestWithEntries } from '@/entities/docs-vault/lib/local-manifest/build-local-manifest';
import { computeAdaptiveRecentChanges, computeVaultHealth, type KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import { changeBetween, graphSnapshotOf, type SnapshotLists } from '@/features/vault-ontology/model/open-vault-snapshot';
import { derivationToInsight } from '@/features/vault-ontology/model/use-ontology-insight';
import { manifestToConceptFacts } from '@/features/vault-ontology/model/use-vault-concept-facts';
import { manifestToFreshnessIndex } from '@/features/vault-ontology/model/use-vault-doc-freshness';
import { encodeOpenVaultSnapshot } from '@/shared/lib/open-vault/encode-snapshot';
import { encodeOpenVaultChange } from '@/shared/lib/open-vault/encode-snapshot-change';
import { vaultValidationCounts } from '@/widgets/app-settings-menu/model/vault-validation-counts';
import { editOf, EDIT_KINDS, summaryOf } from '../../../../scripts/perf/lib/edit-walk.mjs';
import { scaleVaultFiles } from '../../../../scripts/perf/lib/vaults.mjs';
import { MemoryVault } from '../../../../tests/helpers/memory-vault';
import { startWorkClock } from '../../../../tests/helpers/work-clock';
import { buildOntologyMapGraph, type OntologyMapGraph } from '../lib/map-canvas/map-adapter';
import { deriveDustySlugs } from '../lib/map-canvas/topology-dusty';

/**
 * Prints what each step after one saved file costs in this process, beside the same step from
 * nothing: `EDIT_FILES=2000,20000 pnpm exec vitest run --project=perf one-file-edit.perf.test.ts`.
 * The times are a report, never a gate; the one thing asserted is that a save opens one file.
 */

const SIZES = (process.env.EDIT_FILES ?? '2000').split(',').map(Number);
const RUNS = 9;

interface Screens {
  manifest: VaultManifest;
  graph: VaultOntologyDerivation;
  insight: KnowledgeProjectInsight;
  dates: Map<string, string>;
  dusty: ReadonlySet<string>;
  map: OntologyMapGraph;
}

type Took = Map<string, number>;

/** What the search holds of the save before. */
let searchable: Parameters<typeof changeBetween>[0] = { lists: { nodes: [], documents: [], projects: [] }, projectIds: new Map() };

/** Runs every step of a save on `manifest` in the app's order and notes each one's milliseconds. */
function followSave(manifest: VaultManifest, nowMs: number, took: Took): Screens {
  const timed = <T>(step: string, run: () => T): T => {
    const spent = startWorkClock();
    const value = run();
    took.set(step, spent());
    return value;
  };
  const graph = timed('4 relation graph', () => deriveOntologyFromVault(manifest));
  const insight = timed('5 graph for the screens', () => derivationToInsight(graph, 'en'));
  timed('8 validation, map row', () => vaultValidationSummary(manifest));
  timed('8 validation, Settings count', () => vaultValidationCounts(manifest));
  timed('9 health', () => computeVaultHealth(manifest.docs));
  const dates = timed('10 file dates', () => manifestToFreshnessIndex(manifest));
  const dusty = timed('10 dusty set', () => deriveDustySlugs(insight.nodes, dates, nowMs));
  const map = timed('11 map nodes and edges', () => buildOntologyMapGraph(insight.nodes, insight.edges, { dustySlugs: dusty }));
  const lists: SnapshotLists = { nodes: insight.nodes, documents: manifest.docs, projects: deriveProjectsFromVault(manifest) };
  timed('14 search names, the whole folder', () => encodeOpenVaultSnapshot(1, graphSnapshotOf(lists)));
  timed('14 search names, what changed', () => {
    const difference = changeBetween(searchable, lists);
    return typeof difference === 'string' ? null : encodeOpenVaultChange({ openId: 1, revision: 1 }, difference.change);
  });
  searchable = { lists, projectIds: new Map(graphSnapshotOf(lists).projectIds.map((id, at) => [id, at])) };
  timed('15 concept facts', () => manifestToConceptFacts(manifest));
  timed('15 recent changes', () => computeAdaptiveRecentChanges(insight.nodes, dates, nowMs));
  return { manifest, graph, insight, dates, dusty, map };
}

const shown = (values: readonly number[]): string => {
  const { median, least, most } = summaryOf(values);
  return `${median.toFixed(1)} (${least.toFixed(1)}-${most.toFixed(1)})`;
};

it.each(SIZES)('opens one file for one save of a folder of %i files', async (fileCount) => {
  const files: Record<string, string> = scaleVaultFiles(fileCount, 'all');
  const vault = new MemoryVault(files);
  const nowMs = vault.tick();
  let snapshot = await buildLocalManifestWithEntries(vault.root());
  const fromNothing = new Map<string, number[]>();
  const afterEdit = new Map<string, number[]>();
  const note = (into: Map<string, number[]>, key: string, value: number) => into.set(key, [...(into.get(key) ?? []), value]);

  for (let run = 0; run < RUNS; run += 1) {
    const took: Took = new Map();
    followSave(structuredClone(snapshot.build.manifest), nowMs, took);
    for (const [step, spent] of took) note(fromNothing, step, spent);
  }
  followSave(snapshot.build.manifest, nowMs, new Map());

  const opened: number[] = [];
  // Run 0 warms each kind of edit and is not reported.
  for (let run = 0; run <= RUNS; run += 1) {
    for (const kind of EDIT_KINDS) {
      const { path, text } = editOf(files, kind, run);
      if (text === null) vault.remove(path);
      else vault.write(path, text);
      vault.opens.clear();
      const took: Took = new Map();
      const spent = startWorkClock();
      const result = await applyVaultChanges(vault.root(), snapshot, [vault.change(path)]);
      took.set('3 file read and manifest patched', spent());
      if (result.kind !== 'applied') throw new Error(`${kind} of ${path} was ${result.kind}`);
      snapshot = result.snapshot;
      followSave(snapshot.build.manifest, nowMs, took);
      opened.push(vault.opens.size - (text === null ? 0 : 1));
      if (run === 0) continue;
      for (const [step, cost] of took) note(afterEdit, `${step}\0${kind}`, cost);
    }
  }

  const steps = [...new Set([...afterEdit.keys()].map((key) => key.split('\0')[0]))];
  const table = [
    `One saved file of ${fileCount.toLocaleString('en-US')}: ms of work, median of ${RUNS} (least-most)`,
    `| Step | From nothing | ${EDIT_KINDS.join(' | ')} |`,
    `|---|---:|${EDIT_KINDS.map(() => '---:|').join('')}`,
    ...steps.map((step) => {
      const whole = fromNothing.get(step);
      return `| ${step} | ${whole ? shown(whole) : '-'} | ${EDIT_KINDS.map((kind) => shown(afterEdit.get(`${step}\0${kind}`)!)).join(' | ')} |`;
    }),
  ];
  process.stdout.write(`\n${table.join('\n')}\n`);
  expect(new Set(opened)).toEqual(new Set([0]));
});
