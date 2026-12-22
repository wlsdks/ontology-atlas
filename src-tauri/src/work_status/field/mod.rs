//! The field of files: one dot per tracked file, grouped by folder, and which dots are lit. The
//! page gets the names of folders, of lit files and of the one dot it asks about, never the list.

use std::path::Path;

use serde::Serialize;

use super::step_trail::HandKey;

/// The px a field's side is laid out in; a side outside is clamped.
pub(super) const MIN_SIDE_PX: u32 = 64;
pub(super) const MAX_SIDE_PX: u32 = 4095;

#[cfg_attr(
    not(test),
    expect(dead_code, reason = "the field's read is still a stub")
)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FieldStatus {
    Read,
    /// Git listed no names; every other field is then empty or 0.
    Failed,
}

#[cfg_attr(
    not(test),
    expect(dead_code, reason = "the field's read is still a stub")
)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FolderKind {
    Folder,
    Other,
    Loose,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldFolder {
    /// From the repository's top; empty for a pooled plate.
    pub(crate) path: String,
    /// What is drawn on the plate; empty for a pooled plate.
    pub(crate) name: String,
    pub(crate) kind: FolderKind,
    /// 1: a root plate. 2: a plate inside one.
    pub(crate) level: u8,
    /// px in the asked size.
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) w: f64,
    pub(crate) h: f64,
    pub(crate) files: u32,
    /// Its dots are `first_dot` to `first_dot + dots - 1`; a level 1 run holds its level 2 runs.
    pub(crate) first_dot: u32,
    pub(crate) dots: u32,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for FieldFolder {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("FieldFolder")
            .field("kind", &self.kind)
            .field("files", &self.files)
            .finish_non_exhaustive()
    }
}

/// One leaf grid, for the size of a dot and a light.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldLeaf {
    pub(crate) first_dot: u32,
    pub(crate) dots: u32,
    pub(crate) pitch: f64,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldRead {
    pub(crate) status: FieldStatus,
    /// Rises when a dot's index means another file; a resize that keeps `files_per_dot` keeps it.
    pub(crate) generation: u64,
    pub(crate) files: u32,
    /// 1, 2, 4 or 8.
    pub(crate) files_per_dot: u32,
    pub(crate) folders: Vec<FieldFolder>,
    pub(crate) leaves: Vec<FieldLeaf>,
    /// Base64 of little-endian u16 pairs x, y in 1/16 px, by dot. 65535, 65535: a hole.
    pub(crate) positions: String,
    /// Worktrees whose names could not be read or passed 100,000.
    pub(crate) left_out: Vec<String>,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for FieldRead {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("FieldRead")
            .field("status", &self.status)
            .field("generation", &self.generation)
            .field("files", &self.files)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldLightHand {
    #[serde(flatten)]
    pub(crate) hand: HandKey,
    pub(crate) read_at_ms: Option<i64>,
    pub(crate) changed_at_ms: Option<i64>,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldUncommitted {
    pub(crate) worktree_id: String,
    pub(crate) changed_at_ms: Option<i64>,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for FieldUncommitted {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("FieldUncommitted")
            .field("changed_at_ms", &self.changed_at_ms)
            .finish_non_exhaustive()
    }
}

/// One lit file. Two or more `uncommitted` draw the ring.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldLight {
    pub(crate) dot: u32,
    pub(crate) path: String,
    /// Newest act first, one entry a hand.
    pub(crate) hands: Vec<FieldLightHand>,
    pub(crate) uncommitted: Vec<FieldUncommitted>,
    /// Not in Git yet.
    pub(crate) is_new: bool,
    /// An untracked folder, drawn as one dot.
    pub(crate) is_folder: bool,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for FieldLight {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("FieldLight")
            .field("dot", &self.dot)
            .field("hands", &self.hands)
            .finish_non_exhaustive()
    }
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FieldLightsRead {
    /// The field's current generation. When it is not the page's, `lights` is empty and the page
    /// asks the field again.
    pub(crate) generation: u64,
    pub(crate) serial: u64,
    pub(crate) whole: bool,
    /// Changed since `since`, newest act first; at most 2,000 are lit in all.
    pub(crate) lights: Vec<FieldLight>,
    /// Paths no longer lit.
    pub(crate) gone: Vec<String>,
    /// Lit files past 2,000.
    pub(crate) more: u32,
    /// Worktrees with over 5,000 uncommitted files, left out of the rings.
    pub(crate) left_out: Vec<String>,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for FieldLightsRead {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("FieldLightsRead")
            .field("generation", &self.generation)
            .field("serial", &self.serial)
            .field("lights", &self.lights)
            .finish_non_exhaustive()
    }
}

/// The field of the listed worktrees among `worktree_ids`, laid out in `width` by `height` px.
pub(super) fn read(
    _root: &Path,
    _worktree_ids: &[String],
    _width: u32,
    _height: u32,
) -> Option<FieldRead> {
    None
}

/// The files of one dot, 8 at most; `None` when `generation` is not the field's.
pub(super) fn names(_root: &Path, _generation: u64, _dot: u32) -> Option<Vec<String>> {
    None
}

/// The lit files that changed since the answer of serial `since`.
pub(super) fn lights(
    _root: &Path,
    _generation: u64,
    _since: Option<u64>,
) -> Option<FieldLightsRead> {
    None
}
