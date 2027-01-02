const runsOn = (system: RegExp): boolean => typeof navigator !== 'undefined' && system.test(navigator.userAgent);

/** Only a Mac has the menu bar item, which knows the sessions outside Atlas and what the Mac spends. */
export const hasMenuBar = (): boolean => runsOn(/Mac/);

/** Atlas has Moru beside the clock there, in place of the menu bar item. */
export const hasTaskbar = (): boolean => runsOn(/Windows/);

/** Whether Atlas stays once its window is closed; Rust asks the same (`src-tauri/src/app_shell/closed_window.rs`). */
export const staysAfterClosing = (): boolean => hasMenuBar() || hasTaskbar();
