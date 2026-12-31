//! The one desk of what agents changed, once the app knows its folders. `compositions/agent_changes` uses it.

use std::path::Path;
use std::sync::Arc;

use agent_steps::{Settings, StepDesk};
use tauri::{AppHandle, Manager, Runtime};

struct Desk(Arc<StepDesk>);

pub(crate) fn desk_of<R: Runtime>(app: &AppHandle<R>) -> Option<Arc<StepDesk>> {
    let desk = app.try_state::<Desk>();
    desk.map(|desk| Arc::clone(&desk.0))
}

pub(crate) fn keep(app: &AppHandle, settings: Settings) -> Arc<StepDesk> {
    let desk = Arc::new(StepDesk::new(settings));
    app.manage(Desk(Arc::clone(&desk)));
    desk
}

/// What is past its days goes, once the app has opened.
pub(crate) fn tidy(app: &AppHandle) {
    if let Some(desk) = desk_of(app) {
        desk.tidy();
    }
}

/// What is kept of a folder that the person took off the list goes, or of all without one. Of a folder in a
/// repository that is still on the list by itself nothing does.
pub(crate) fn forget(app: &AppHandle, folder: Option<&Path>) -> std::io::Result<()> {
    let Some(desk) = desk_of(app) else {
        return Ok(());
    };
    folder.map_or_else(|| desk.forget_all(), |folder| desk.forget(folder, &is_open))
}

fn is_open(folder: &Path) -> bool {
    crate::vault::GrantedSource::named(&folder.to_string_lossy()).is_ok()
}
