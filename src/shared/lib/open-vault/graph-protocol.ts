// Generated from `src-tauri/src/open_vault/graph_answers.rs` by ts-rs; do not edit. Regenerate with
// `OPEN_VAULT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml graph_answers::bindings`.

export type ReachQuestion = { "ask": "around", concept: string, } | { "ask": "outward", concept: string, locale: string, } | { "ask": "path", from: string, to: string, };

/**
 * The answer to the question of the same `ask`; null where the folder has no such concept, or no
 * way joins the two.
 */
export type ReachAnswer = { "ask": "around", reach: ConceptReach | null, } | { "ask": "outward", reach: OutwardReach | null, } | { "ask": "path", path: ShortPath | null, };

export type ConceptReach = {
/**
 * Every concept that depends on it, directly or through others, notes included.
 */
dependents: number,
/**
 * Every concept it depends on, counted alike.
 */
dependencies: number,
/**
 * The dependents the map draws, by the fewest dependencies to each: the first list is one
 * away. A way through something the map does not draw is not taken.
 */
dependentsByHop: Array<Array<string>>, };

export type OutwardReach = {
/**
 * Every concept the map draws.
 */
totalConcepts: number,
/**
 * Within one step, within two and within three.
 */
byDepth: [OutwardDepth, OutwardDepth, OutwardDepth], };

export type OutwardDepth = { concepts: number,
/**
 * The domain holding the most concepts first, then by name.
 */
domains: Array<OutwardDomain>, };

/**
 * The concepts reached in one domain, or in none.
 */
export type OutwardDomain = { domain: string | null, title: string | null, concepts: number,
/**
 * Whether it is the domain the walk started in.
 */
isOwn: boolean, };

export type ShortPath = {
/**
 * The concepts passed, both ends included.
 */
concepts: Array<string>,
/**
 * The id of the relation each step takes, one fewer than the concepts.
 */
relations: Array<string>, };

export type FolderHealthAnswer = {
/**
 * `healthy`, or `needs_attention` when a check warns or fails.
 */
status: "healthy" | "needs_attention", checks: Array<HealthCheck>,
/**
 * The count of dependency cycles is a floor: the search spent its budget.
 */
dependencyCyclesPartial: boolean,
/**
 * The slugs of the groups nothing joins to the largest one, the largest first.
 */
islands: Array<Array<string>>, };

export type HealthCheck = { id: "vault_present" | "compile_issues" | "unresolved_edges" | "dependency_cycles" | "relation_recommendations" | "components", status: "pass" | "warn" | "fail" | "info", count: number, };

export type ChangesQuestion = { "ask": "mark", takenAt: number, } | { "ask": "compare", baseline: ChangeBaseline, } | { "ask": "renew", first: FirstChangeBaseline, };

/**
 * The answer to the question of the same `ask`.
 */
export type ChangesAnswer = { "ask": "mark", baseline: ChangeBaseline, } | { "ask": "compare", changes: GraphChanges, } | { "ask": "renew", baseline: ChangeBaseline, };

/**
 * A graph as the page stores it: each text once, and the rest by place.
 */
export type ChangeBaseline = {
/**
 * 2, the form written here.
 */
v: number, takenAt: number,
/**
 * The concepts, then every other id a relation names.
 */
ids: Array<string>,
/**
 * The signature of each concept.
 */
sigs: number[], kinds: Array<string>,
/**
 * Each concept's place in `kinds`, -1 when it had none.
 */
kindOf: Array<number>,
/**
 * The names of the relations.
 */
types: Array<string>,
/**
 * Three places for each relation: from and to in `ids`, and the name in `types`.
 */
edges: Array<number>, };

/**
 * The form stored before: signatures unhashed and relations as one text.
 */
export type FirstChangeBaseline = { takenAt: number, nodeSigs: Array<[string, string]>, nodeKinds: Array<[string, string]>, edgeKeys: Array<string>, };

export type GraphChanges = { total: number, addedConcepts: number, changedConcepts: number, removedConcepts: number, addedRelations: number, removedRelations: number,
/**
 * The ids of the concepts added, then of those changed.
 */
touched: Array<string>, };
