//! What an open folder tells the WebView. Every message names the open and the revision it belongs
//! to. An open is `progress` and `rows` under its first revision, then `ready`; each watcher batch
//! after it is one `changed` under the next revision. A batch too large to be a change is `reset`,
//! then the folder again as on open, under the next revision.
//!
//! The WebView drops a message of another open, applies `changed` only when it names the revision
//! it holds plus one, and after `reset` forgets every row. A gap is answered by one
//! `open_vault_resync`, which starts with `reset`.

use std::sync::Arc;

use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use crate::rows::{
    ConceptRow, DocumentRow, FolderCensus, FolderContents, ProjectRow, RelationRow, SourceFileRow,
    TreeRow, WalkNotice,
};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FolderMessage {
    pub open_id: u32,
    /// The state of the folder the message makes or describes; it goes up by one for each batch.
    pub revision: u32,
    #[serde(flatten)]
    pub event: FolderEvent,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum FolderEvent {
    /// Notes read so far, of the notes the walk found.
    Progress { read: u32, total: u32 },
    /// Rows of a folder still being read, against the rows this revision sent so far.
    Rows(RowsPart),
    /// Every row of the revision has been sent.
    Ready,
    /// What the revision changes of the one before it.
    Changed(RowsPart),
    /// Forget every row; the folder follows as on open.
    Reset,
    /// The folder can no longer be read. The rows sent stay as they were and nothing follows.
    Failed { error: FolderFailure },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum FolderFailure {
    /// The folder is no longer where it was opened.
    FolderGone,
    ReadFailed,
}

/// One of the `parts` messages a set of changes came in, numbered from 1. They apply together
/// once the last arrives; a list that did not change is absent.
///
/// Notes, sources and images are in the app's order (Korean collation, then code units), projects
/// in the order of their notes. Concepts are in the order of their notes, then the ones only a
/// relation names; relations in the order of the notes that declare them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct RowsPart {
    pub part: u32,
    pub parts: u32,
    #[serde(flatten)]
    pub rows: RowChanges,
}

/// What changes of each list, in the orders [`RowsPart`] gives.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct RowChanges {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub documents: Vec<Splice<DocumentRow>>,
    /// Notes saved with no other change to their row, by their position after `documents`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub saved: Vec<SavedTime>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub concepts: Vec<Splice<ConceptRow>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub relations: Vec<Splice<RelationRow>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub projects: Vec<Splice<ProjectRow>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub sources: Vec<Splice<SourceFileRow>>,
    /// The paths of the folder's images.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub images: Vec<Splice<str>>,
    /// The rows under each folder of the documents tree, keyed by its path (the root's is empty):
    /// folders first, then the app's order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub tree: Vec<KeyedSplice<TreeRow>>,
    /// Per slug, the notes that link to it or name it in a relation, in the app's order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub backlinks: Vec<KeyedSplice<str>>,
    /// Per tag, the slugs of its notes by code unit.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub tags: Vec<KeyedSplice<str>>,
    /// Replaces the one before it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub census: Option<Arc<FolderCensus>>,
    /// Replaces the one before it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub contents: Option<FolderContents>,
    /// Replaces the one before it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub walk: Option<Arc<WalkNotice>>,
    /// The slugs of the notes whose new version here is a save of the app's own, so the page does
    /// not announce it as someone else's.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<_>"))]
    pub own_writes: Vec<Arc<str>>,
}

/// A run of a list that gives way: `removed` rows from `position` on leave and `rows` take their
/// place. Splices come in order and never overlap, and every position is the list's own from
/// before any of them; two at one position insert one after the other.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct Splice<Row: ?Sized> {
    pub position: u32,
    pub removed: u32,
    pub rows: Vec<Arc<Row>>,
}

/// A [`Splice`] of the list kept under `key`. A list left empty leaves with its key, and a key
/// never seen holds an empty list.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct KeyedSplice<Row: ?Sized> {
    pub key: Arc<str>,
    pub position: u32,
    pub removed: u32,
    pub rows: Vec<Arc<Row>>,
}

/// A note's position and the modification time it has now, written as a pair.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct SavedTime(
    pub u32,
    #[cfg_attr(feature = "typescript", ts(type = "number"))] pub i64,
);

// Derived `Clone` and `PartialEq` would ask them of `Row` itself, which a shared row never needs
// to clone and `str` cannot give.
impl<Row: ?Sized> Clone for Splice<Row> {
    fn clone(&self) -> Self {
        Self {
            rows: self.rows.clone(),
            ..*self
        }
    }
}

impl<Row: ?Sized + PartialEq> PartialEq for Splice<Row> {
    fn eq(&self, other: &Self) -> bool {
        (self.position, self.removed) == (other.position, other.removed) && self.rows == other.rows
    }
}

impl<Row: ?Sized> Clone for KeyedSplice<Row> {
    fn clone(&self) -> Self {
        Self {
            key: self.key.clone(),
            rows: self.rows.clone(),
            ..*self
        }
    }
}

impl<Row: ?Sized + PartialEq> PartialEq for KeyedSplice<Row> {
    fn eq(&self, other: &Self) -> bool {
        (&self.key, self.position, self.removed) == (&other.key, other.position, other.removed)
            && self.rows == other.rows
    }
}
