import type { OntologyMapEdge, OntologyMapNode } from '@/widgets/ontology-map';

import { sampleLayoutLocale } from '../layout/sample-flat-layout-source';
import type { SampleLayoutLocale } from '../layout/sample-layout-frames';
import type { SampleGraph } from './sample-graph-types';

/** `storefront.<locale>.json`, written from `samples/storefront` by `pnpm sample:graph`. */
const GRAPHS: Record<SampleLayoutLocale, () => Promise<{ default: unknown }>> = {
  en: () => import('./storefront.en.json'),
  ko: () => import('./storefront.ko.json'),
  ja: () => import('./storefront.ja.json'),
  zh: () => import('./storefront.zh.json'),
};

/** The files hold no concept of a kind the map leaves out. */
type MapKind = OntologyMapNode['kind'];

interface SampleNeighbour {
  id: string;
  name: string;
  kind: MapKind;
}

export interface SampleConceptFacts extends SampleNeighbour {
  /** The concept's own opening paragraph; null when its document has none. */
  summary: string | null;
  needs: SampleNeighbour[];
  neededBy: SampleNeighbour[];
  contains: SampleNeighbour[];
  belongsTo: SampleNeighbour[];
  related: SampleNeighbour[];
}

export interface SampleMapGraph {
  nodes: OntologyMapNode[];
  edges: OntologyMapEdge[];
  conceptById: ReadonlyMap<string, SampleConceptFacts>;
}

/** Fetches a locale's graph on demand, so no other page carries it. */
export async function loadSampleGraph(locale: string): Promise<SampleGraph> {
  const file = await GRAPHS[sampleLayoutLocale(locale)]();
  return file.default as SampleGraph;
}

/**
 * What the map and its panel read. The map lays itself out from its relations and ignores
 * coordinates, so they are zero; a sample has no history, so nothing is marked recent or stale.
 * O(concepts + relations).
 */
export function sampleMapGraph({ concepts, relations }: SampleGraph): SampleMapGraph {
  const neighbours = concepts.map(({ id, name, kind }) => ({ id, name, kind: kind as MapKind }));
  const at = (places: readonly number[]) => places.map((place) => neighbours[place]!);
  return {
    nodes: concepts.map((concept) => ({
      id: concept.id,
      label: concept.name,
      kind: concept.kind as MapKind,
      size: concept.members,
      x: 0,
      y: 0,
      isHub: concept.hub,
      ownerKey: null,
      recentlyUpdated: false,
      stale: false,
      fullDegree: concept.links,
      descendantCount: concept.members,
    })),
    edges: relations.map(([from, to, type]) => {
      const source = concepts[from]!.id;
      const target = concepts[to]!.id;
      return {
        id: `${source}--${type}-->${target}`,
        source,
        target,
        relationType: type,
        relationQuality: null,
        evidenceCount: 1,
        kind: type === 'contains' ? 'contains' : 'depends',
        declaredBySlug: null,
      };
    }),
    conceptById: new Map(
      concepts.map((concept, place) => [
        concept.id,
        {
          ...neighbours[place]!,
          summary: concept.summary,
          needs: at(concept.needs),
          neededBy: at(concept.neededBy),
          contains: at(concept.contains),
          belongsTo: at(concept.belongsTo),
          related: at(concept.related),
        },
      ]),
    ),
  };
}

/** The counts the page states in its markup, read at build time from the file the map loads. */
export async function readSampleCensus(locale: string): Promise<{ conceptCount: number; relationCount: number }> {
  const { concepts, relations } = await loadSampleGraph(locale);
  return { conceptCount: concepts.length, relationCount: relations.length };
}
