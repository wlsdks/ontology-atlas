interface Returns {
  /** A folder was open. It is the last one, so it opens again and nobody is asked which. */
  readonly hadFolder: boolean;
  /** The version this run of Atlas has installed, which a new page cannot know by itself. */
  readonly installedUpdate: string | null;
}

/**
 * What stood in the window that the person closed and that Atlas made anew; `null` at a start. Rust says it
 * before the page runs (`src-tauri/src/app_shell/closed_window.rs`).
 */
export const windowReturns = (): Returns | null =>
  typeof window !== 'undefined' && 'atlasReturns' in window ? (window.atlasReturns as Returns) : null;
