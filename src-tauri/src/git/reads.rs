use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use super::kept_dates::KeptDates;

/// What this domain's operations read.
#[derive(Clone, Default)]
pub(crate) struct Reads {
    pub(super) kept: Arc<KeptDates>,
}

impl Reads {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let kept = app.try_state::<Arc<KeptDates>>();
        Self {
            kept: kept.map_or_else(Arc::default, |kept| Arc::clone(&kept)),
        }
    }
}
