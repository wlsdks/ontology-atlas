// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The lines of one concept’s code that changed since its document. */
    gray_area_change: { kind: 'fetch'; input: GrayAreaChangeInput; output: ChangeRead; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What the chosen documents say beside what the connected code does. */
    gray_area_evidence: { kind: 'fetch'; input: GrayAreaEvidenceInput; output: EvidenceRead; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The code folder a check of this project would read. */
    gray_area_scope: { kind: 'fetch'; input: GrayAreaScopeInput; output: ScopeRead; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Whether the documents and the code are still what a check read. */
    gray_area_standing: { kind: 'fetch'; input: GrayAreaStandingInput; output: boolean; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
}

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * What a person may see of one change.
 */
export type ChangeRead = { "kind": "lines", parts: Array<GrayAreaChangedPart>,
/**
 * More lines changed than are shown.
 */
isCut: boolean, } | { "kind": "no-lines" } | { "kind": "withheld" };

export type CheckEvidence = { snapshotId: SnapshotId, measuredAt: Moment, basis: EvidenceBasis, nodes: Array<GrayAreaNode>, edges: Array<GrayAreaEdge>, imports: Array<GrayAreaImport>, drift: Array<GrayAreaDrift>, recordedReads: Array<RecordedRead>, witnesses: Array<GrayAreaWitness>, leftOut: Array<LeftOut>, coverage: GrayAreaCoverage, };

/**
 * How many.
 */
export type Count = number;

/**
 * Whether the dates of the documents and of the code could be compared. Without this an empty list
 * of changes would read as "nothing changed".
 */
export type DatesRead = "compared" | "code-without-history" | "documents-without-history" | "unread";

/**
 * What a check stood on. While all of it holds, so does the evidence.
 */
export type EvidenceBasis = { projectSlug: string, selectedUids: Array<string>, sourceId: SourceId, sourceFingerprint: string, sourceRoots: Array<string>, graphDigest: string, bodyDigest: string, bindingDigest: string, };

export type EvidenceRead = { "kind": "read", evidence: CheckEvidence, } | { "kind": "stopped", why: GrayAreaStop,
/**
 * The documents whose `uid` does not tell them apart: the check read the folder without them,
 * which may be what stopped it.
 */
leftOut: Array<LeftOut>, };

export type GrayAreaChangeInput = { vaultPath: AskedVault, projectSlug: string,
/**
 * Where the concept's code lies in the project's own code folder, which no caller names.
 */
path: string, documentCommit?: string | null,
/**
 * The date Git gives the document, compared with the code's history alone.
 */
documentDate: string, };

export type GrayAreaChangedLine = { isAdded: boolean, text: string, };

/**
 * Changed lines of one place in a file, under the line that opens what they stand in.
 */
export type GrayAreaChangedPart = { within: string | null, lines: Array<GrayAreaChangedLine>, };

export type GrayAreaCoverage = { filesScanned: Count,
/**
 * The code files that lie in `source_folders`.
 */
inventoryFiles: Count, sourceFolders: Array<string>, maxFiles: Count, importsAvailable: boolean, importsLimited: boolean, unresolvedImports: Count, unsupported: Array<string>, readsLimited: boolean, recordedReadsTotal: Count, dates: DatesRead,
/**
 * Concepts naming code for which Git has no date, of the document or of the code.
 */
undated: Count, limits: Array<string>, };

/**
 * Code whose last commit is later than its document's. The dates are Git's own words, with the offset
 * each was committed under.
 */
export type GrayAreaDrift = { slug: string, path: string, documentDate: string, documentCommit: string | null, sourceDate: string, sourceCommit: string | null, subject: string | null, };

export type GrayAreaEdge = { from: string, to: string, via: string,
/**
 * The reason the document gives for the relation.
 */
rationale: string | null, };

export type GrayAreaEvidenceInput = { vaultPath: AskedVault, projectSlug: string, selectedUids: Array<string>,
/**
 * The connection whose folder the person agreed to have read.
 */
expectedBindingDigest: string, };

export type GrayAreaImport = { from: string, to: string, kind: string, sourceRole: string, importUsage: string, };

/**
 * One document of the ontology, as the check read it.
 */
export type GrayAreaNode = { uid: string, slug: string, title: string,
/**
 * Every `display` name the document has, under the key it is written as.
 */
names: { [key in string]: string }, kind: string, path: string | null,
/**
 * The first paragraph, which defines the concept; none where a table or a list stands there.
 */
definition: string | null, body: string, bodyDigest: string, };

export type GrayAreaScopeInput = { vaultPath: AskedVault, projectSlug: string,
/**
 * The folder a person just chose in the system's dialog, where the check asked for one.
 */
picked?: PickedSource | null, };

export type GrayAreaStandingInput = { vaultPath: AskedVault,
/**
 * The `basis` of the check, as it was answered.
 */
basis: ToldBasis,
/**
 * The code files whose lines it showed.
 */
seen: Array<ToldFile>, };

/**
 * What stood in the way of a check. The page says each in a sentence of its own.
 */
export type GrayAreaStop = "binding-missing" | "binding-invalid" | "binding-ambiguous" | "binding-record-invalid" | "binding-record-newer" | "binding-unreadable" | "binding-identity-changed" | "binding-changed" | "source-rejected" | "source-not-granted" | "source-missing" | "source-unavailable" | "source-filename-unsupported" | "source-changed-during-read" | "source-selection-mismatch" | "git-unavailable" | "scope-limit" | "scope-no-code" | "scope-invalid" | "scope-changed" | "changed-during-read" | "unsupported-platform" | "vault-limit" | "vault-link" | "vault-unavailable" | "graph-limit" | "reader-refused" | "reader-timeout" | "reader-unavailable" | "reader-boundary-unavailable" | "unexplained";

/**
 * The lines of one code file that a document of the check names.
 */
export type GrayAreaWitness = { "kind": "read", path: string, text: string, actualRange: LineRange, fullFileSha256: string, citation: string, isWholeFile: boolean, } | { "kind": "refused", path: string, reason: string, };

/**
 * One document left out, and the first fault it was left out for.
 */
export type LeftOut = { slug: string, reason: LeftOutFor, };

/**
 * The fault the ontology's reader names.
 */
export type LeftOutFor = "missing-uid" | "invalid-uid" | "duplicate-uid" | "invalid-merged-uids" | "invalid-merged-uid" | "duplicate-merged-uid" | "primary-merged-uid-collision";

export type LineRange = { startLine: Count, endLine: Count, };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type PickedSource = { sourcePath: string,
/**
 * The connection the person was asked about.
 */
expectedBindingDigest: string, };

export type RecordedRange = { path: string, from: Count, to: Count, };

/**
 * What a document itself says nobody has read or settled yet.
 */
export type RecordedRead = { slug: string, kind: string, statement: string, paths: Array<string>, ranges: Array<RecordedRange>, };

export type ScopeRead = { "kind": "ready", sourcePath: string, sourceId: SourceId, bindingDigest: string, maxFiles: Count, } | { "kind": "needs-access", sourcePath: string, bindingDigest: string,
/**
 * A newer Atlas wrote the list of folders, so the choice is kept only until Atlas quits.
 */
isUntilQuit: boolean, } | { "kind": "stopped", why: GrayAreaStop, };

/**
 * The digest of what a check stood on: two checks that share it found the same.
 */
export type SnapshotId = string;

/**
 * The connected folder as the record names it, by the digest of its kind and its real path.
 */
export type SourceId = string;

export type ToldBasis = { projectSlug: string, selectedUids: Array<string>, sourceId: string, sourceFingerprint: string, sourceRoots: Array<string>, graphDigest: string, bodyDigest: string, bindingDigest: string, };

export type ToldFile = { path: string, fullFileSha256: string, };
