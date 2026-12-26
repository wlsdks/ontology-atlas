/** Whether Atlas stays in the menu bar once its window is closed; Rust asks the same (`src-tauri/src/app_shell/closed_window.rs`). */
export const staysAfterClosing = (): boolean => typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent);
