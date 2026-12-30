//! How much of their plans the agents have used, for the panel under the menu-bar item and the usage panel of the
//! page. Asked while one of them stands open and never else, and not at all once the person switched it off.

#[cfg(target_os = "macos")]
mod panel_reading;

use tauri::{AppHandle, Runtime};

#[cfg(target_os = "macos")]
pub(crate) use self::panel_reading::stands_by;
#[cfg(target_os = "macos")]
pub(super) use self::panel_reading::{Watching, known, watches};

use agent_programs::plan_use::Used;

/// The page keeps the choice and says it on every screen, as the panel opens with no page open too.
#[tauri::command(async)]
pub(crate) fn plan_use_set_read(app: AppHandle, is_on: bool) {
    actor_kit::blocking::in_place(|| keeps(&app, is_on));
}

/// What Codex said last, for the usage panel of the page, after it is asked where that is wanted. `None` once the
/// person switched the reading off.
#[cfg(target_os = "macos")]
pub(crate) fn codex_told(app: &AppHandle<impl Runtime>, asks: bool) -> Option<Used> {
    panel_reading::codex_told(app, asks)
}

/// No setting switches it here, so nothing is asked.
#[cfg(not(target_os = "macos"))]
pub(crate) fn codex_told(_: &AppHandle<impl Runtime>, _: bool) -> Option<Used> {
    None
}

#[cfg(target_os = "macos")]
fn keeps(app: &AppHandle, is_on: bool) {
    panel_reading::keeps(app, is_on);
}

#[cfg(not(target_os = "macos"))]
fn keeps(_: &AppHandle, _: bool) {}
