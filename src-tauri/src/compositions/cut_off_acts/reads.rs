use std::path::PathBuf;

use act_door::Door;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) door: Door,
    /// The real path of a folder the page names; `None` for one the person did not open.
    pub(super) granted: fn(&str) -> Option<PathBuf>,
}

impl Reads {
    pub(crate) fn through(door: Door, granted: fn(&str) -> Option<PathBuf>) -> Self {
        Self { door, granted }
    }
}
