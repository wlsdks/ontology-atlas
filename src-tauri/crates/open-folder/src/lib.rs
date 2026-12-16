//! One open folder: the rows every screen reads, held in Rust and sent to the WebView once, then
//! only what a saved file changes. The app, the `site-data` program and the tests hold a folder
//! through this crate, so none of them has a copy of its rules.

mod message;
mod rows;

pub use message::{
    FolderEvent, FolderFailure, FolderMessage, KeyedSplice, RowChanges, RowsPart, SavedTime, Splice,
};
pub use rows::{
    ConceptRow, DocumentRow, FolderCensus, MapPosition, NotMappedAreas, ProjectRow,
    ProjectTimeline, RelationRow, RelationType, SourceFileRow, TreeRow, TreeRowType, WalkNotice,
};
#[cfg(feature = "typescript")]
pub use rows::{FrontmatterDiagnostic, FrontmatterValue};
