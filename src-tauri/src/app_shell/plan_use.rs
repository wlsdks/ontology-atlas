//! How much of their plans the agents have used, for the panel under the menu-bar item. Asked while the
//! panel stands open and never else, and not at all once the person switched it off.

#[cfg(target_os = "macos")]
mod panel_reading;

use tauri::AppHandle;

#[cfg(target_os = "macos")]
pub(crate) use self::panel_reading::{Lasts, Plan, PlanWindow, Plans, Used, stands_by};
#[cfg(target_os = "macos")]
pub(super) use self::panel_reading::{Watching, watches};

/// The page keeps the choice and says it on every screen, as the panel opens with no page open too.
#[tauri::command(async)]
pub(crate) fn plan_use_set_read(app: AppHandle, is_on: bool) {
    actor_kit::blocking::in_place(|| keeps(&app, is_on));
}

#[cfg(target_os = "macos")]
fn keeps(app: &AppHandle, is_on: bool) {
    panel_reading::keeps(app, is_on);
}

#[cfg(not(target_os = "macos"))]
fn keeps(_: &AppHandle, _: bool) {}
