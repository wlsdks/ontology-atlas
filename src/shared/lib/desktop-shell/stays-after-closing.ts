/**
 * Whether this build stays in the menu bar once its window is closed. No release sets the switch yet, and
 * Rust reads the same one (`src-tauri/src/app_shell/closed_window.rs`).
 */
export const staysAfterClosing = (): boolean => import.meta.env.ATLAS_PUBLIC_STAYS_AFTER_CLOSING === 'on' && onMac();

const onMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent);
