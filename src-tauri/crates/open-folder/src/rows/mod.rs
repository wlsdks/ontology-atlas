//! The rows of an open folder, as the WebView receives them. An optional field is left out of the
//! JSON when there is none.

mod contents;
mod document;
mod graph;
mod listing;
mod project;

pub use contents::{FolderContents, FolderKind, FolderShape};
pub use document::{DocumentRow, NotMappedAreas};
#[cfg(feature = "typescript")]
pub use document::{FrontmatterDiagnostic, FrontmatterValue};
pub use graph::{ConceptRow, FolderCensus, RelationRow, RelationType};
pub use listing::{SourceFileRow, TreeRow, TreeRowType, WalkNotice};
pub use project::{MapPosition, ProjectRow, ProjectTimeline};
