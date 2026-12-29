//! That a person had the folder of a work cleared away, and what is held of it until it comes back.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// What the line of a work keeps of its folder while that is cleared away. What was uncommitted lies in
/// Git under `name`; the line only finds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tidied {
    pub at: i64,
    /// The main checkout: the one the work was started in may be gone by the time it comes back.
    pub main: PathBuf,
    /// The newest commit of the branch.
    pub head: String,
    /// The full name that holds `changes`, or `head` where there are none.
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changes: Option<HeldChanges>,
    /// A press began to make the folder again, and did not yet come to its end.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub comes_back: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldChanges {
    pub commit: String,
    pub files: usize,
}

impl Tidied {
    /// The commit that `name` holds.
    pub fn points_at(&self) -> &str {
        let changes = self.changes.as_ref();
        changes.map_or(&self.head, |changes| &changes.commit)
    }
}
