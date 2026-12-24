use tauri::{AppHandle, Runtime};

pub(super) mod operations;

/// What the feature's operations need of the app.
#[derive(Clone)]
pub(super) struct Needs;

impl Needs {
    pub(super) fn of<R: Runtime>(_: &AppHandle<R>) -> Self {
        Self
    }
}
