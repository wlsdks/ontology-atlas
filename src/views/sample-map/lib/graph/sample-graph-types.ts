// Generated from `src-tauri/crates/map-model/src/sample.rs` by ts-rs; do not edit. Regenerate with
// `SAMPLE_GRAPH_WRITE_TYPES=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-model sample_types`.

export type ConceptKind = "project" | "domain" | "capability" | "element" | "other";

export type RelationType = "contains" | "depends_on" | "describes" | "related_to" | "is_a";

/**
 * A concept and what its panel shows. Each list of neighbours is in the folder's order, what the
 * concept states first.
 */
export type SampleConcept = { id: string, name: string, kind: ConceptKind, summary: string | null,
/**
 * The concept most relations point at, the first by id of equals.
 */
hub: boolean,
/**
 * The relations that start or end at it.
 */
links: number,
/**
 * The capabilities and elements under it.
 */
members: number, needs: Array<number>, neededBy: Array<number>, contains: Array<number>, belongsTo: Array<number>,
/**
 * Neighbours `related_to` joins, whichever of the two states it.
 */
related: Array<number>, };

/**
 * Every drawn concept, in the folder's order, and each relation between two of them as its ends'
 * places in that list and its type.
 */
export type SampleGraph = { concepts: Array<SampleConcept>, relations: Array<[number, number, RelationType]>, };
