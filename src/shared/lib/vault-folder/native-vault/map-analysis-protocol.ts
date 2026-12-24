// Generated from `src-tauri/crates/map-analysis-record/` by ts-rs; do not edit. Regenerate with
// `MAP_ANALYSIS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p map-analysis-record bindings`.

/**
 * A part of a whole, as a line records it: how many abilities, and how many of them are off the map.
 */
export type MapAnalysisShare = { total: number, offMap: number, };

/**
 * Abilities on the map out of found, with their share in whole percent.
 */
export type MappedShare = { mapped: number, total: number,
/**
 * Rounded half up, and never 100 while one ability is off the map.
 */
percent: number, };

/**
 * The line a mapping run reads, by its place in the lines asked about.
 */
export type WidestShare = { line: number, share: MappedShare, };

/**
 * How many areas of the source there are, and how many of them no concept maps.
 */
export type MapAnalysisAreas = { total: number, notMapped: number, };

/**
 * The concepts an analysis added, changed and removed, summed over its sessions.
 */
export type MapAnalysisConcepts = { added: number, changed: number, removed: number, };

/**
 * Where an analysis began: a person's press of Analyse, or an agent's own session.
 */
export type MapAnalysisOrigin = "press" | "session";

/**
 * One analysis of the record, in the field names the page reads.
 */
export type MapAnalysis = { id: string, number: number, origin: MapAnalysisOrigin, startedAt: string, at: string, agent: string | null, sourceCommit: string | null, sourceDirty: boolean | null, abilities: MapAnalysisShare | null,
/**
 * `abilities` as the screens state it.
 */
share: MappedShare | null, areas: MapAnalysisAreas | null, concepts: MapAnalysisConcepts, sessions: number, };

/**
 * The record as the map reads it: no file, a file no line of which parses, or its analyses and how
 * many lines a newer Atlas wrote beside them.
 */
export type MapAnalysisRecordState = { "kind": "absent" } | { "kind": "unreadable" } | { "kind": "read", analyses: Array<MapAnalysis>, newerLines: number, readAtMs: number, };
