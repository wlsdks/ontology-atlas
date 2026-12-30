// Generated from `src-tauri/crates/folder-answers/src/tree_facts.rs` by ts-rs; do not edit.
// Regenerate with `TREE_FACTS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas tree_facts_bindings`.
import type { FolderContents } from './open-vault-protocol';

/**
 * The list a screen asks of the open folder.
 */
export type TreeFactsQuestion = { "list": "concept-index", language: ReaderLanguage, } | { "list": "realm", language: ReaderLanguage,
/**
 * The concept's id.
 */
concept: string,
/**
 * At most `REALM_CROSSINGS_MAX` are answered.
 */
crossings: number, } | { "list": "project", language: ReaderLanguage, slug: string, } | { "list": "documents", language: ReaderLanguage, group: DocumentsGroup, sort: DocumentsSort, } | { "list": "related-notes",
/**
 * The project's slug, then every other name links use for it.
 */
names: Array<string>, title: string | null,
/**
 * At most `RELATED_NOTES_MAX` are answered.
 */
limit: number, } | { "list": "map-summary" };

/**
 * The list asked for, under its name.
 */
export type TreeFactsReply = { "list": "concept-index", index: ConceptIndex, } | { "list": "realm", realm: RealmFacts | null, } | { "list": "project", project: ProjectFacts, } | { "list": "documents", folders: Array<FolderOrder>, } | { "list": "related-notes", notes: Array<RelatedNote>, } | { "list": "map-summary", summary: VaultMapSummary, };

/**
 * The language the screen is read in: which name a row shows, and the alphabet that orders them.
 */
export type ReaderLanguage = "en" | "ko" | "ja" | "zh";

/**
 * The map's index from top to bottom, and the counts its rows and the map's badges show.
 * Concepts are named by their position in the folder's list of them.
 */
export type ConceptIndex = { concepts: Array<number>,
/**
 * Per row of `concepts`, its steps from the top.
 */
depths: Array<number>, map: MapCounts,
/**
 * Every domain and project, the fullest first.
 */
holdings: Array<ConceptHolding>, };

/**
 * What the map draws.
 */
export type MapCounts = { concepts: number, relations: number, };

/**
 * What one concept holds, through any number of steps.
 */
export type ConceptHolding = { concept: number, domains: number, capabilities: number, elements: number, };

/**
 * One domain or project opened on its own.
 */
export type RealmFacts = { elements: number, capabilities: number, domains: number,
/**
 * Steps from the realm to what it holds deepest.
 */
depth: number,
/**
 * Every relation that leaves the realm, containment left out.
 */
boundary: number,
/**
 * The first of them, by kind, then the names of their ends.
 */
crossings: Array<RealmCrossing>, };

/**
 * A relation that leaves the realm, by its position in the folder's relations.
 */
export type RealmCrossing = { relation: number,
/**
 * The concept on the other side.
 */
outside: number,
/**
 * Where a click goes: the domain around it, or itself.
 */
jump: number, };

/**
 * What one project's page counts and lists. Concepts are named by their position in the folder's
 * list of them.
 */
export type ProjectFacts = { domains: number, capabilities: number, elements: number,
/**
 * Documents in the project, or one relation away from a concept in it.
 */
documents: number,
/**
 * Relations the map draws with both ends in the project, the project's own among them.
 */
relations: number,
/**
 * The project's domains, the fullest first.
 */
composition: Array<DomainFacts>,
/**
 * Domains, capabilities and elements that no project holds, by name: the map draws them, and
 * no project's counts have them.
 */
unheld: Array<number>, };

export type DomainFacts = { concept: number,
/**
 * Through any number of steps, as everywhere a domain is counted.
 */
capabilities: number, elements: number,
/**
 * Every capability under the domain, the most connected first.
 */
held: Array<CapabilityFacts>,
/**
 * Elements the domain contains directly, the most connected first.
 */
loose: Array<number>, };

export type CapabilityFacts = { concept: number,
/**
 * Every element under it, nested ones included.
 */
elements: number,
/**
 * The elements whose nearest capability is this one, so over a domain they add up to its own
 * count.
 */
ownElements: number,
/**
 * Elements it contains directly, the most connected first.
 */
direct: Array<number>, };

/**
 * Which rows of a folder come first.
 */
export type DocumentsGroup = "folders" | "docs";

export type DocumentsSort = "name" | "recent";

/**
 * One folder of the documents tree whose rows are not shown in the order the folder's tree lists
 * them in.
 */
export type FolderOrder = {
/**
 * The root's is empty.
 */
path: string,
/**
 * The rows from top to bottom, by their position in that list.
 */
order: Array<number>, };

export type RelatedNote = { slug: string,
/**
 * Every reason that holds, the surest first.
 */
reasons: Array<RelatedNoteReason>, };

/**
 * Why a note is about the project, by the name its row shows.
 */
export type RelatedNoteReason = "frontmatter.projects" | "wikilink" | "project-url" | "title" | "summary" | "tag";

export type VaultMapSummary = { format: 2,
/**
 * Every concept of the folder, drawn or not.
 */
counts: MapKindCounts,
/**
 * One byte a concept, its kind's place in `MAP_CONCEPT_KINDS`, as base64.
 */
nodes: string,
/**
 * Two bytes a line, the places of its ends in `nodes`, as base64; the first `tree` lines are
 * the containment tree, the holder first.
 */
edges: string, tree: number,
/**
 * The name of each domain of the first ring, by its place in `nodes`.
 */
labels: Array<[number, string]>,
/**
 * The same names in each language the map writes them in (`display_<locale>`), only where one
 * differs from the name in `labels`.
 */
localized?: { [key in string]: Array<[number, string]> },
/**
 * How many concepts each of them holds in the folder, drawn or not.
 */
held: Array<[number, number]>, };

export type MapKindCounts = { project: number, domain: number, capability: number, element: number, };

export type ListedFolder = { "outcome": "read", contents: FolderContents, mapSummary: VaultMapSummary, } | { "outcome": "over-cap" };

export type OpenedFolder = {
/**
 * The project the map stands in, when the person opened that project too; `null` when only
 * the map was opened, whatever its folder is called.
 */
projectRoot: string | null,
/**
 * Where the map stands below the folder: empty for the folder itself, `null` when no note
 * anywhere it is looked for says it is one.
 */
map: string | null,
/**
 * A folder that is a map under a name of its own (`docs-map`, `docs/meaning`), looked for only when
 * `map` is `null`. It may be a sample, so a person is asked before it opens.
 */
mapElsewhere: string | null,
/**
 * Whether the map found holds a concept or an organization document, not only a README, the
 * project's note, the starter's examples or the app's records: then no agent is asked for a first
 * map of it.
 */
holdsConcepts: boolean,
/**
 * Holds a build file, or more source files than notes.
 */
isCode: boolean,
/**
 * Something else stands where the map would be made, or what stands there cannot be read.
 */
atlasTaken: boolean, };

export type ConnectedCode = "connected" | "out-of-reach" | "none" | "unknown";

export type CodeReach = {
/**
 * The project this map stands in, when the person opened that project too.
 */
projectRoot: string | null, code: ConnectedCode,
/**
 * When any agent last finalized the map; `null` when none did, or the record does not read.
 */
finalizedAt: string | null, };

/**
 * Which files make a folder worth naming.
 */
export type OutlineOf = "source" | "notes";

export type ProjectOutline = {
/**
 * Fullest first.
 */
folders: Array<OutlineFolder>, };

export type OutlineFolder = {
/**
 * Below the project's root.
 */
path: string,
/**
 * Files in it and below it, less those of a folder listed on its own. A walk that stops at
 * `MAX_NAMES` makes it only a size beside the others, so no screen writes it as a number.
 */
files: number, };
