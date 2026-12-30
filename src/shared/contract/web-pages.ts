// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Streams {
    /** What the page of each browser tab says of itself: its address, its title and how it loads. */
    web_pages: { kind: 'stream'; input: WebPagesInput; snapshot: WebPagesSnapshot; item: WebPagesItem; code: never };
  }
}

/**
 * What the page of a browser tab says of itself.
 */
export type PageState = {
/**
 * While a page did not come, the address that was asked for.
 */
address: string, title: string, canGoBack: boolean, canGoForward: boolean, isLoading: boolean,
/**
 * What the person types goes to the page.
 */
hasKeyboard: boolean, trouble: PageTrouble | null,
/**
 * The address of a file the page wanted to save, which a tab never does.
 */
refusedDownload: string | null, };

export type PageTrouble = "offline" | "no-answer" | "not-secure" | "stopped";

export type StandingPage = { page: number, state: PageState, };

export type WebPagesInput = Record<symbol, never>;

export type WebPagesItem = { "kind": "says", standing: StandingPage, } | { "kind": "closed", page: number, };

export type WebPagesSnapshot = { pages: Array<StandingPage>, };
