/** Neural's reading of the graph: which cluster a concept sits in and how many dependencies it carries. */
export interface NeuralGraph {
  /** Concept id → id of the domain whose cluster it belongs to; a domain maps to itself. */
  clusterOf: ReadonlyMap<string, string>;
  /** Dependencies in either direction, per concept that has one. */
  dependencyCount: ReadonlyMap<string, number>;
  domainIds: readonly string[];
}

const graphs = new WeakMap<object, NeuralGraph>();
let newest: NeuralGraph = { clusterOf: new Map(), dependencyCount: new Map(), domainIds: [] };

/** Keeps the graph Rust answered for the world whose relations `edges` are. */
export function holdNeuralGraph(edges: object, graph: NeuralGraph): void {
  graphs.set(edges, graph);
  newest = graph;
}

/**
 * The graph of the world whose relations `edges` are. A world no layout answered yet is drawn over
 * the cloud before it, so it reads that cloud's graph. O(1).
 */
export function neuralGraphOf(edges: object): NeuralGraph {
  return graphs.get(edges) ?? newest;
}
