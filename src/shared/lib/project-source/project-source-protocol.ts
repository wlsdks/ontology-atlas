// Generated from `src-tauri/crates/project-source/` by ts-rs; do not edit. Regenerate with
// `PROJECT_SOURCE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p project-source bindings`.

/**
 * One document of the project and how many concepts on the map open it.
 */
export type ScopeDocument = { slug: string, nodes: number, };

/**
 * An element a concept lists that has no note: the map draws it under the title the list gives it.
 */
export type LooseElement = { id: string, title: string, };

/**
 * The project as the map draws it. The page names it until the folder itself is held in Rust.
 */
export type ProjectSourceScope = {
/**
 * In folder order.
 */
documents: Array<ScopeDocument>,
/**
 * Elements a concept lists that have no note of their own.
 */
loose: Array<LooseElement>, };

export type SourceKind = "git" | "folder";

export type ProjectSourceReadStatus = "ok" | "missing" | "malformed" | "unavailable" | "newer";

export type ProjectSourceStatus = "not_measured" | "needs_evidence" | "review_required" | "invalid" | "verified_current";

export type ProjectSourceCurrentness = "current" | "stale" | "unavailable";

export type ProjectSourceGapId = "source_unbound" | "source_gone" | "source_unreadable" | "multiple_active_sources" | "receipt_missing" | "receipt_malformed" | "source_role_evidence_missing" | "declared_source_path_missing" | "source_inventory_truncated" | "ontology_changed" | "source_changed";

export type ProjectSourceActionId = "connect_source" | "repair_source_binding" | "measure_source" | "record_source_role" | "repair_source_path" | "review_inventory_limit" | "remeasure_source" | "use_current_evidence";

export type ProjectSourceGap = { id: ProjectSourceGapId, nodeSlug?: string, };

export type ProjectSourceNextAction = { id: ProjectSourceActionId, target?: string, };

/**
 * What a screen draws of one project's connected code. The private folder is never in it.
 */
export type ProjectSourceView = { contractVersion: number, projectSlug: string, status: ProjectSourceStatus, currentness: ProjectSourceCurrentness, measuredAt: string | null, topGap: ProjectSourceGap | null, nextAction: ProjectSourceNextAction, bindingCardinality: number, sourceKind: SourceKind | null,
/**
 * The copy-safe text a handoff carries, its fields in the inspector's order.
 */
handoff: string, };

/**
 * A declared path the folder does not hold, and the one concept that declares it.
 */
export type ProjectSourceRepair = { nodeSlug: string, path: string, };

/**
 * The whole answer for one project.
 */
export type ProjectSourceReading = { readStatus: ProjectSourceReadStatus, view: ProjectSourceView, repair: ProjectSourceRepair | null,
/**
 * The receipt asks for a path to be repaired, and no one concept on the map can be opened for
 * it, so it is said to need measuring again.
 */
repairUnavailable: boolean,
/**
 * The recorded folder while it is gone or cannot be read, so a person can recognize it. It is
 * kept out of the view, whose words an agent may be handed.
 */
unreadFolder: string | null, };

/**
 * One project's binding, as the screens read it.
 */
export type ProjectSourceBinding = { projectSlug: string, sourceId: string,
/**
 * The private folder; it never enters a receipt or a handoff.
 */
rootPath: string, kind: SourceKind, boundAt: string,
/**
 * Whether the repository around the open folder holds it too; `false` where that cannot be told.
 */
isOfOpenRepository: boolean, };

/**
 * A recorded folder that is not on the disk. The record is kept, and counts again once it is back.
 */
export type GoneProjectSource = { projectSlug: string, rootPath: string, };

export type ProjectSourceBindings = { status: ProjectSourceReadStatus, bindings: Array<ProjectSourceBinding>,
/**
 * Never in `bindings`, so a screen that reads only those treats the project as not connected.
 */
gone: Array<GoneProjectSource>, };

export type ProposalConfidence = "high" | "medium" | "low";

export type ProposalSupport = { total: number, supported: number, missing: number, };

/**
 * The repository around the vault, offered as the project's code. It never binds itself: a person
 * presses.
 */
export type ProposedProjectSource = { rootPath: string, confidence: ProposalConfidence,
/**
 * How many of the paths the project declares the folder holds.
 */
witnessSummary: ProposalSupport, };

/**
 * Why a press changed nothing.
 */
export type ProjectSourceFailure = "sidecar_malformed" | "sidecar_newer" | "sidecar_unavailable" | "measurement_failed" | "persistence_failed";

/**
 * What a press of connect, measure or measure again did.
 */
export type ProjectSourceMeasurement = { "kind": "measured", reading: ProjectSourceReading, } | { "kind": "failed", failure: ProjectSourceFailure,
/**
 * What the screen now says, where the recorded folder itself could not be measured: the
 * press found out what the screen did not know.
 */
reading?: ProjectSourceReading, };
