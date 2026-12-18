// Generated from `src-tauri/crates/folder-answers/src/validation/` by ts-rs; do not edit. Regenerate with
// `VALIDATION_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml validation::bindings`.
import type { NotMappedAreas } from './open-vault-protocol';

/**
 * One question about what is wrong with, or unsaid in, the open folder.
 */
export type ValidationQuestion = { "type": "counts" } | { "type": "document", slug: string, draft?: DocumentDraft | null, } | { "type": "lists", preferred: DocumentCollection,
/**
 * An address no document has as its slug.
 */
address?: string | null, } | { "type": "gaps" } | { "type": "reviews" } | { "type": "review", slug: string, } | { "type": "reviewDigest", slug: string, } | { "type": "notMapped", slugs: Array<string>, };

export type ValidationAnswer = { "type": "counts" } & ProblemCounts | { "type": "document" } & DocumentProblems | { "type": "lists" } & DocumentLists | { "type": "gaps" } & MeaningGaps | { "type": "reviews", rows: Array<ReviewQueueRow>, } | { "type": "review", standing: ReviewStanding, } | { "type": "reviewDigest", digest: string, } | { "type": "notMapped", notes: Array<NotMappedNote>, };

export type ProblemCounts = { errors: number, warnings: number,
/**
 * The documents with at least one error.
 */
documentsWithErrors: number, };

/**
 * A kind change being edited.
 */
export type DocumentDraft = { kind: string, domain: string,
/**
 * Where the change would move the document, or null when it stays.
 */
movesTo: string | null, };

export type DocumentProblems = {
/**
 * Errors first.
 */
issues: Array<DocumentIssue>,
/**
 * References no document of the folder answers to; none for a person's own note.
 */
dangling: Array<string>, misfiled: Array<MisfiledReference>, };

export type DocumentIssue = {
/**
 * The code `validate_vault` gives it.
 */
code: string, severity: IssueSeverity, };

export type IssueSeverity = "error" | "warning";

/**
 * An entry in a list named for a kind whose document is another kind.
 */
export type MisfiledReference = { token: string, key: string, kind: string, };

/**
 * A list a person can choose.
 */
export type DocumentCollection = "all" | "guides" | "ontology";

export type DocumentLists = {
/**
 * The documents that state one of the kinds a person may write.
 */
concepts: PositionSet,
/**
 * The ontology list; the guides are every other document.
 */
ontology: PositionSet, counts: ListCounts, first: FirstDocuments,
/**
 * The list to open on: the preferred one, or every document when it has none to read.
 */
opensOn: DocumentCollection,
/**
 * The document the address asked about names, or that address when it names none.
 */
address: string | null, };

export type ListCounts = { all: number, guides: number, ontology: number, };

/**
 * The first document of each list that may open unasked; an architecture profile never does.
 */
export type FirstDocuments = { concepts: string | null, all: string | null, guides: string | null, ontology: string | null, };

/**
 * The places kept, as hexadecimal digits: each digit holds four places, the first in its lowest
 * bit, so 20,000 documents are 5,000 characters. A place past the end is not kept.
 */
export type PositionSet = string;

/**
 * What a person can fill in once they know what a thing means.
 */
export type MeaningGaps = {
/**
 * The documents whose body does not say what the concept is (`definition-missing`).
 */
definition: PositionSet,
/**
 * The documents whose kind needs a `domain:` they do not name.
 */
domain: PositionSet, };

/**
 * A document that waits for a person.
 */
export type ReviewQueueRow = { slug: string, title: string, reason: ReviewQueueReason, note?: string, reviewedBy?: string, };

export type ReviewQueueReason = "raised" | "changed-since-review" | "unverifiable";

export type ReviewStanding = "not-confirmed" | "current" | "changed-since-review" | "unknown" | "unreadable";

/**
 * What one note says is not on the map yet.
 */
export type NotMappedNote = { slug: string,
/**
 * False when the note could not be read, which says nothing about what is left.
 */
read: boolean, areas: NotMappedAreas | null, };

export type CodeEntry = {
/**
 * `/`-separated, in NFC, relative to the code folder.
 */
path: string,
/**
 * In the order the document cites them.
 */
ranges: Array<CodeRange>, };

/**
 * Lines of the entry file, both ends included.
 */
export type CodeRange = { startLine: number, endLine: number, };

/** Why a question has no answer. */
export type ValidationRefusal = 'note-unknown' | 'note-unread';

/** The folder a document of each kind lives in; any other kind lives at the folder's root. */
export const KIND_FOLDERS: Readonly<Record<string, string>> = {
  domain: 'domains',
  capability: 'capabilities',
  element: 'elements',
};
