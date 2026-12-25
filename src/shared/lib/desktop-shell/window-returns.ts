/**
 * Whether Atlas made this window anew after the person had closed it with a folder open. It then opens that
 * folder, which is the last one, and does not ask which. Rust says so before the page runs
 * (`src-tauri/src/app_shell/closed_window.rs`).
 */
export const windowReturns = (): boolean => typeof window !== 'undefined' && 'atlasReturns' in window;
