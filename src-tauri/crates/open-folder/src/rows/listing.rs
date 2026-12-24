use std::sync::Arc;

use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// A file under `sources/`, listed by its name and stamp and never read here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct SourceFileRow {
    pub path: Arc<str>,
    pub name: Arc<str>,
    /// The extension in lower case, empty for none.
    pub format: Arc<str>,
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub bytes: u64,
    /// Whole milliseconds since 1970.
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub mtime: i64,
    /// Another file has this name too, spelled in the other Unicode form, so the row names no one
    /// file and nothing opens it until one is renamed.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<bool>"))]
    pub is_named_twice: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum TreeRowType {
    Dir,
    Doc,
}

/// One line of the documents tree, under the folder its list is keyed by. A note beside a folder
/// of the same name is one `doc` row whose path also keys a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct TreeRow {
    pub name: Arc<str>,
    pub path: Arc<str>,
    #[serde(rename = "type")]
    pub row_type: TreeRowType,
    /// Of the note; absent for a folder.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub slug: Option<Arc<str>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub title: Option<Arc<str>>,
}

/// What the read left out, so a count of documents never passes for all of them.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct WalkNotice {
    /// The walk stopped at its limit of files or of folder depth.
    pub walk_truncated: bool,
    /// Folders never entered: dependencies, build output, declared caches.
    pub pruned_dirs: Vec<String>,
    /// The build output folders among them that hold notes.
    pub skipped_note_dirs: Vec<String>,
    /// Notes over the size a note may have.
    pub unread_notes: Vec<String>,
}
