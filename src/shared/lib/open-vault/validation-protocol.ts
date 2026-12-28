// Generated from `src-tauri/crates/folder-answers/src/validation/` by ts-rs; do not edit. Regenerate with
// `VALIDATION_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens validation::bindings`.
import type { NotMappedAreas } from './open-vault-protocol';

/**
 * One question about what is wrong with, or unsaid in, the open folder.
 */
export type ValidationQuestion = { "type": "counts" } | { "type": "document", slug: string, draft?: DocumentDraft | null, } | { "type": "lists", preferred: DocumentCollection,
/**
 * An address no document has as its slug.
 */
address?: string | null, } | { "type": "gaps" } | { "type": "reviews" } | { "type": "review", slug: string, } | { "type": "reviewDigest", slug: string, } | { "type": "notMapped", slugs: Array<string>, } | { "type": "noteDetails", slugs: Array<string>, } | { "type": "beside", slug: string, text: string, locale: string, };

export type ValidationAnswer = { "type": "counts" } & ProblemCounts | { "type": "document" } & DocumentProblems | { "type": "lists" } & DocumentLists | { "type": "gaps" } & MeaningGaps | { "type": "reviews", rows: Array<ReviewQueueRow>,
/**
 * The slugs of the documents whose approval still describes what they say.
 */
current: Array<string>, } | { "type": "review", standing: ReviewStanding, } | { "type": "reviewDigest", digest: string, } | { "type": "notMapped", notes: Array<NotMappedNote>, } | { "type": "noteDetails", notes: Array<NoteDetails | null>, } | { "type": "beside", notes: Array<BesideNote>, };

export type ProblemCounts = { errors: number, warnings: number,
/**
 * The documents with at least one error.
 */
documentsWithErrors: number,
/**
 * The first of them, in the folder's order.
 */
withErrors: Array<DocumentWithError>, };

/**
 * A document to open, by the address and the name a person knows it by.
 */
export type DocumentWithError = { slug: string,
/**
 * Absent when the document writes no title of its own.
 */
title?: string, };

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
dangling: Array<string>, misfiled: Array<MisfiledReference>,
/**
 * Null when every line of the head was read.
 */
unreadLine: UnreadLine | null, };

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
 * The first line of the head the app could not read.
 */
export type UnreadLine = {
/**
 * Counted from the file's first line, which is 1.
 */
line: number, fault: HeadFault, };

/**
 * What is wrong with a line of the head, for the page to say in the reader's language.
 */
export type HeadFault = "noKeyValue" | "itemWithoutKey" | "indentedUnderKey" | "unsafeKey" | "notAList" | "quoteNeverCloses" | "quoteClosesEarly" | "bracketNeverCloses" | "braceNeverCloses" | "headNeverCloses";

/**
 * A list a person can choose.
 */
export type DocumentCollection = "all" | "guides" | "ontology";

export type DocumentLists = {
/**
 * The documents that state one of the kinds a person may write, and those the app cannot read as
 * one: left out, a slip in a file would take it from the list and the search that find it.
 */
concepts: PositionSet,
/**
 * The ontology list; the guides are every other document.
 */
ontology: PositionSet, counts: ListCounts,
/**
 * The documents that never open unasked: the architecture profiles.
 */
profiles: Array<string>,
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

export type NoteDetails = { headings: Array<NoteHeading>,
/**
 * The body's first words as plain text, cut at a word.
 */
excerpt: string, wordCount: number, };

/**
 * One heading of a note and the anchor its page gives it.
 */
export type NoteHeading = {
/**
 * 1 to 6.
 */
depth: number, text: string,
/**
 * The same id the viewer gives the heading (`src/shared/lib/vault-document/heading-anchor.ts`).
 */
slug: string, };

/**
 * One document beside the question.
 */
export type BesideNote = { slug: string,
/**
 * What the map calls it in the reader's language.
 */
name: string, kind: string, tie: BesideTie,
/**
 * The name of its own domain, for a concept the question names.
 */
domain: string | null,
/**
 * What it is, or why the two are tied; empty when neither is written.
 */
text: string, };

export type BesideTie = "named" | "domain" | "dependsOn" | "dependedOn";

export type CodeEntry = {
/**
 * `/`-separated, in NFC, relative to the code folder.
 */
path: string,
/**
 * In the order the document cites them.
 */
ranges: Array<CodeRange>,
/**
 * The document's `path:` names this very file, so taking `path:` out takes the file away.
 */
isOwn: boolean, };

/**
 * Lines of the entry file, both ends included.
 */
export type CodeRange = { startLine: number, endLine: number, };

/** The most notes one question may name; `askInParts` asks a longer list in parts. */
export const NOTES_PER_QUESTION_MAX = 64;

/** The folder a document of each kind lives in; any other kind lives at the folder's root. */
export const KIND_FOLDERS: Readonly<Record<string, string>> = {
  domain: 'domains',
  capability: 'capabilities',
  element: 'elements',
};

/** The kinds the map draws, in the order its records count them. */
export const MAP_CONCEPT_KINDS = ['project', 'domain', 'capability', 'element'] as const;

/** Each list a holder names its parts in: the kind the list holds and the kinds that keep it. */
export const CONTAINMENT_LISTS = [
  { list: 'domains', kind: 'domain', holders: ['project'] },
  { list: 'capabilities', kind: 'capability', holders: ['project', 'domain'] },
  { list: 'elements', kind: 'element', holders: ['project', 'domain', 'capability'] },
] as const;
