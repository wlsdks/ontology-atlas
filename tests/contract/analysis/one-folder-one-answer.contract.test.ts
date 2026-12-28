import { describe, expect, it } from 'vitest';

import { buildConnections, groupConnectionsByRole, isMapConcept, type OntologyTreeNode } from '@/entities/knowledge-graph';
import { derivationToInsight } from '@/features/vault-ontology/model/use-ontology-insight';
import type { TreeFactsQuestion, TreeFactsReply } from '@/shared/lib/open-vault/tree-facts-protocol';
import { conceptIndexView } from '@/views/home/lib/index-panel/concept-index-view';
import { buildTopologyOntologyDrawerModel } from '@/views/home/lib/inspector/topology-ontology-drawer';
import { buildOntologyMapGraph } from '@/widgets/ontology-map';
import { projectHoldings } from '@/views/project-detail/model/domain-composition';
import { conceptDomains } from '@/views/unknowns/model/concept-domains';
import { buildFullDetailGroups } from '@/widgets/full-detail';
import { readConceptReach } from '@/widgets/ontology-map';
import { resolveGraphAttention } from '@/widgets/ontology-map/flat-graph/attention';

import { readRepositoryFolderFiles } from '../../../scripts/design/look/folder-files.mjs';
import { askServeProgram } from '../../../scripts/design/look/source-text-program.mjs';
import { FOLDER_SHAPES } from '../../helpers/folder-shapes';
import { reachThroughRust } from '../../helpers/graph-answers-through-rust';
import { heldFolderThroughRust, type FolderThroughRust, type HeldFile } from '../../helpers/held-folder-through-rust';
import { mapModelOf } from '../../helpers/map-model';
import { layOutHexBoard } from '../../helpers/view-layouts';

/**
 * Several surfaces answer the same question about one folder, each with its own code: the map, its
 * detail panel, full detail, the INDEX, the hex board, the project page, Unknowns and the walks in
 * Rust. Whatever the folder looks like, a person must read one answer. A new surface that answers
 * one of these questions joins its row here; a new question is a new `same(...)`.
 */

const LOCALE = 'ko';
const HOLDS = 'how many capabilities and elements it holds';

/** What a person counts in the files: the capabilities and elements of each domain or project. */
type Holdings = Readonly<Record<string, readonly [capabilities: number, elements: number]>>;

/** `question · concept: surface = answer, ...` for every question two surfaces answer differently. */
async function disagreements(files: Readonly<Record<string, HeldFile>>, holds: Holdings = {}): Promise<{ asked: number; split: string[] }> {
  const folder = await heldFolderThroughRust(files);
  const split: string[] = [];
  let asked = 0;
  const same = (question: string, concept: string, answers: Record<string, unknown>) => {
    asked += 1;
    const stated = question === HOLDS ? holds[concept] : undefined;
    const texts = Object.entries(stated ? { ...answers, stated } : answers).map(([surface, answer]) => [surface, JSON.stringify(answer)] as const);
    if (new Set(texts.map(([, text]) => text)).size > 1) {
      split.push(`${question} · ${concept}: ${texts.map(([surface, text]) => `${surface} = ${text}`).join(', ')}`);
    }
  };
  await askEverySurface(folder, same);
  return { asked, split };
}

async function treeFacts<List extends TreeFactsReply['list']>(
  { identity: at }: FolderThroughRust,
  question: Extract<TreeFactsQuestion, { list: List }>,
) {
  const answered = await askServeProgram({ command: 'open_vault_tree_facts', at, question });
  if ('error' in answered) throw new Error(String(answered.error));
  return answered.ok as Extract<TreeFactsReply, { list: List }>;
}

const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort();

async function askEverySurface(folder: FolderThroughRust, same: (question: string, concept: string, answers: Record<string, unknown>) => void) {
  const { nodes, edges } = derivationToInsight(folder.mirror.ontology, LOCALE);
  const index = conceptIndexView(nodes, (await treeFacts(folder, { list: 'concept-index', language: LOCALE })).index);
  const graph = buildOntologyMapGraph(nodes, edges, { census: index.census });
  const model = mapModelOf(graph.nodes, graph.edges);
  const board = layOutHexBoard(graph.nodes, graph.edges).layout;
  const unknowns = conceptDomains(folder.mirror.ontology);
  const concepts = nodes.filter(isMapConcept);
  const label = new Map(graph.nodes.map((node) => [node.id, node.label]));
  const drawn = new Set(concepts.map((concept) => concept.id));
  const listed = holdersInList(index.rows);

  same('how many concepts', 'folder', { map: graph.nodes.length, index: index.conceptCount });
  same('how many relations', 'folder', { map: graph.edges.length, index: index.relationCount });

  for (const { id } of concepts) {
    if (!listed.has(id)) continue;
    const detail = buildFullDetailGroups(id, nodes, edges);
    const panel = groupConnectionsByRole(buildConnections(id, nodes, edges));
    same('what holds it', id, {
      list: listed.get(id),
      panel: panel.belongsTo.map((row) => row.id),
      detail: detail.belongsTo.rows.map((row) => row.id),
    });
  }

  for (const { id, kind, evidenceIds, hasOwnDocument } of concepts) {
    if (kind === 'project') continue;
    const lines = resolveGraphAttention(model, id, true);
    const panel = readConceptReach(model, id, LOCALE)!;
    const walked = await reachThroughRust(folder.identity, { ask: 'outward', concept: id, locale: LOCALE });
    same('how many concepts', id, { map: graph.nodes.length, walk: walked.reach!.totalConcepts });
    same('what is joined to it', id, {
      map: sorted(lines.lines.map((line) => (line.from === id ? line.to : line.from))),
      // A domain's other relations are the panel's alone: its lines stand for its members'.
      panel: sorted([...panel.needs, ...panel.neededBy, ...(kind === 'domain' ? [] : panel.other)].map((row) => row.id)),
      ...(kind !== 'domain' && { detail: sorted(fullDetailEnds(id)) }),
    });
    same('how many it needs and needs it', id, {
      ...(lines.reach && { map: [lines.reach.needs, lines.reach.neededBy] }),
      panel: [panel.needs.length, panel.neededBy.length],
    });
    if (kind === 'domain') {
      const counted = index.census.get(id)!;
      const drawnDomain = model.domainById.get(id)!;
      const region = board.regions.find((candidate) => candidate.domainId === id)!;
      const realm = (await treeFacts(folder, { list: 'realm', language: LOCALE, concept: id, crossings: 0 })).realm!;
      same(HOLDS, id, {
        map: [drawnDomain.capabilityCount, drawnDomain.elementCount],
        panel: [panel.domainUnits!.capabilities, panel.domainUnits!.elements],
        board: [region.capabilityCount, region.elementCount],
        index: [counted.capabilityCount, counted.elementCount],
        realm: [realm.capabilities, realm.elements],
      });
      continue;
    }
    const around = (await reachThroughRust(folder.identity, { ask: 'around', concept: id })).dependents?.[0] ?? [];
    same('who needs it', id, { panel: sorted(panel.neededBy.map((row) => row.id)), walk: sorted(around) });
    same('which domain it is in', id, {
      map: model.domainOf.get(id) ?? null,
      ...(hasOwnDocument && { unknowns: unknowns.domainOf.get(evidenceIds[0]!)?.id ?? null }),
      ...(kind === 'capability' && { panel: buildTopologyOntologyDrawerModel(nodes.find((node) => node.id === id)!, nodes, edges).ownerDomain?.id ?? null }),
    });
  }

  for (const { id, kind } of concepts) {
    if (kind !== 'project') continue;
    const counted = index.census.get(id)!;
    const page = projectHoldings(nodes, (await treeFacts(folder, { list: 'project', language: LOCALE, slug: id.replace(/^project:/, '') })).project);
    const realm = (await treeFacts(folder, { list: 'realm', language: LOCALE, concept: id, crossings: 0 })).realm!;
    same(HOLDS, id, {
      index: [counted.capabilityCount, counted.elementCount],
      realm: [realm.capabilities, realm.elements],
      page: [page.capabilities, page.elements],
    });
    for (const domain of page.composition) {
      const row = index.census.get(domain.id)!;
      same(HOLDS, domain.id, {
        index: [row.capabilityCount, row.elementCount],
        page: [domain.capabilityCount, domain.elementCount],
      });
      same('what it is called', domain.id, { map: label.get(domain.id), page: domain.title });
    }
  }

  function fullDetailEnds(id: string): string[] {
    const { dependsOn, usedBy, related } = buildFullDetailGroups(id, nodes, edges);
    return [...dependsOn.rows, ...usedBy.rows, ...related.rows].map((row) => row.id).filter((far) => drawn.has(far));
  }
}

/** What stands directly over each row of the concept list, as a list of none or one. */
function holdersInList(rows: readonly OntologyTreeNode[]): Map<string, string[]> {
  const holders = new Map<string, string[]>(rows.map((row) => [row.node.id, []]));
  for (const row of rows) for (const child of row.children) holders.get(child.node.id)!.push(row.node.id);
  return holders;
}

/**
 * What each domain holds in the folders where the answer is easy to get wrong: every level down
 * counts, each concept once, in the domain its own file states or else in the first that lists it.
 */
const HELD: Readonly<Record<string, Holdings>> = {
  'two domains list one capability': { 'domain:pay': [2, 2], 'domain:order': [1, 0] },
  'two domains list a capability that states none': { 'domain:pay': [1, 1], 'domain:order': [2, 1] },
  'a domain read first lists a capability of another': { 'domain:pay': [2, 2], 'domain:order': [1, 0] },
  'a capability lists an element of another domain': { 'domain:pay': [2, 1], 'domain:order': [1, 1] },
  'a capability holds a capability': { 'domain:pay': [3, 3], 'project:shop': [4, 3] },
  'a domain holds a domain': { 'domain:pay': [3, 2], 'domain:fees': [1, 0], 'project:shop': [4, 2] },
  'an element holds an element': { 'domain:pay': [2, 3] },
};

describe('every surface answers a question about one folder alike', () => {
  it.each(['docs/ontology', 'samples/storefront'])('in %s', async (root) => {
    const files = readRepositoryFolderFiles(root) as { relativePath: string; mtimeMs: number; content: string }[];
    const { asked, split } = await disagreements(Object.fromEntries(files.map(({ relativePath, mtimeMs, content }) => [relativePath, { content, mtimeMs }])));
    expect(split).toEqual([]);
    expect(asked, 'the folder asked too little to prove anything').toBeGreaterThan(100);
  });

  it.each(Object.entries(FOLDER_SHAPES))('in a folder where %s', async (shape, files) => {
    const { asked, split } = await disagreements(files, HELD[shape]);
    expect(split).toEqual([]);
    expect(asked).toBeGreaterThan(20);
  });
});
