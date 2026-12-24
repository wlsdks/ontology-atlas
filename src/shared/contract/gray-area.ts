// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface GrayAreaOperations {
  /** The lines of one concept’s code that changed since its document. */
  gray_area_change: { kind: 'fetch'; input: GrayAreaChangeInput; output: ChangeRead };
}

/**
 * What a person may see of one change.
 */
export type ChangeRead = { "kind": "lines", parts: Array<GrayAreaChangedPart>,
/**
 * More lines changed than are shown.
 */
isCut: boolean, } | { "kind": "no-lines" } | { "kind": "withheld" };

export type GrayAreaChangeInput = { vaultPath: Text, projectSlug: Text,
/**
 * Where the concept's code lies in the project's own code folder, which no caller names.
 */
path: Text, documentCommit?: Text | null,
/**
 * The date Git gives the document, compared with the code's history alone.
 */
documentDate: Text, };

export type GrayAreaChangedLine = { isAdded: boolean, text: string, };

/**
 * Changed lines of one place in a file, under the line that opens what they stand in.
 */
export type GrayAreaChangedPart = { within: string | null, lines: Array<GrayAreaChangedLine>, };

/**
 * A text a caller sends, of at most `BYTES` bytes of UTF-8. A longer one is refused as it is read, and
 * so is one with a control character other than a line feed or a tab. The refusal never quotes it.
 */
export type Text = string;
