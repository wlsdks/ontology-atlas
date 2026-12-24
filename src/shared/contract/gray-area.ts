// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface GrayAreaOperations {
  /** The lines of one concept’s code that changed since its document. */
  gray_area_change: { kind: 'fetch'; input: GrayAreaChangeInput; output: ChangeRead; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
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
