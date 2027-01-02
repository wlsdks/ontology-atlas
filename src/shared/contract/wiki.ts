// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The newest commits whose title or reason has the words and whose lines still stand, each at its part. */
    wiki_find: { kind: 'fetch'; input: WikiFindInput; output: WikiFindOutput; code: never };
    /** Why one part of the code is as it is: the commits whose lines still stand in it. */
    wiki_part: { kind: 'fetch'; input: WikiPartInput; output: WikiPartOutput; code: never };
    /** The newest commits that said why and still stand, each at the part of the code it wrote most of. */
    wiki_recent: { kind: 'fetch'; input: WikiRecentInput; output: WikiRecentOutput; code: never };
  }
}

/**
 * The folder the window holds, as the page knows it.
 */
export type AskedMap = { openId: number, revision: number,
/**
 * The page's count of the times it had Git read again.
 */
look: number, };

/**
 * How many.
 */
export type Count = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * Whether a file that moved is followed, which takes longer: the first look at a whole history takes seconds.
 */
export type MovedFiles = "left-out" | "followed";

export type PartNamed = { "kind": "concept", slug: string, map: AskedMap, } | { "kind": "folder", path: string, };

export type RecentChange = { part: WikiPlace, change: WikiChange, };

/**
 * A commit whose lines still stand.
 */
export type WikiChange = { commit: string, committedAt: Moment | null,
/**
 * The subject without its type and its pull request.
 */
title: string,
/**
 * The first sentences of the reason; empty where the commit gives none in words.
 */
lead: string, paragraphs: Array<string>,
/**
 * Its lines that stand here.
 */
lines: Count,
/**
 * The file with the most of them first.
 */
files: Array<WikiFile>,
/**
 * Files beside those named.
 */
moreFiles: Count, };

export type WikiFile = { path: string, lines: Count, };

export type WikiFindInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * Without one, or without a concept, a part is a folder of code.
 */
map?: AskedMap | null,
/**
 * The concepts that are parts, by their slugs.
 */
concepts: Array<string>, words: string, movedFiles: MovedFiles, };

export type WikiFindOutput = { "kind": "read", found: Array<RecentChange>,
/**
 * A file that a commit names is gone, so there may be more with `MovedFiles::Followed`.
 */
mayMissMoved: boolean, } | { "kind": "map-moved" } | { "kind": "unread", why: WikiUnread, };

export type WikiPartInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, part: PartNamed, };

export type WikiPartOutput = { "kind": "read",
/**
 * Lines of code that were read; none where the part has no code in this repository.
 */
lines: Count,
/**
 * Files of code that were not read: too many, too long, or refused by Git.
 */
filesUnread: Count,
/**
 * Why it is this way: the change with the most lines first. Without a reason in words anywhere, the
 * changes with a title alone.
 */
reasons: Array<WikiChange>,
/**
 * What went wrong here, in the same order.
 */
repairs: Array<WikiChange>,
/**
 * Every other change, up to a limit.
 */
rest: Array<WikiChange>, restCount: Count,
/**
 * Lines are older than the history that was cloned, so nothing says who wrote them.
 */
isCut: boolean, } | { "kind": "map-moved" } | { "kind": "unread", why: WikiUnread, };

export type WikiPlace = { "kind": "concept", slug: string, } | { "kind": "folder", path: string, };

export type WikiRecentInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * Without one, or without a concept, a part is a folder of code.
 */
map?: AskedMap | null,
/**
 * The concepts that are parts, by their slugs.
 */
concepts: Array<string>,
/**
 * The person's clock from UTC, for the days.
 */
minutesEast: number, };

export type WikiRecentOutput = { "kind": "read",
/**
 * The newest day first; in one day the change with the most lines first. A part stands once, at its
 * newest day.
 */
recent: Array<RecentChange>,
/**
 * Every folder that holds code itself, where the call named no concept.
 */
folders: Array<string>,
/**
 * The clone holds the newest history alone.
 */
isCut: boolean, } | { "kind": "map-moved" } | { "kind": "unread", why: WikiUnread, };

export type WikiUnread = "not-granted" | "no-repository" | "no-commit" | "unreadable";
