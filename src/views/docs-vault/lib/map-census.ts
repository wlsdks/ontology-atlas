import { isMapConcept } from '@/entities/knowledge-graph';

export interface MapCensus {
  concepts: number;
  relations: number;
  /** Documents whose kind the map does not draw. */
  offMap: number;
}

/** What the map draws of the folder, counted as its own list counts it. O(nodes + edges). */
export function mapCensusOf({ nodes, edges }: {
  nodes: readonly { id: string; kind: string }[];
  edges: readonly { from: string; to: string }[];
}): MapCensus {
  const drawn = new Set(nodes.filter(isMapConcept).map(({ id }) => id));
  return {
    concepts: drawn.size,
    relations: edges.filter(({ from, to }) => drawn.has(from) && drawn.has(to)).length,
    offMap: nodes.length - drawn.size,
  };
}
