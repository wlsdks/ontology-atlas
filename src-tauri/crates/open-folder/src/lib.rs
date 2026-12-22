//! One open folder: the rows every screen reads, held in Rust and sent to the WebView once, then
//! only what a saved file changes. The app, the `site-data` program and the tests hold a folder
//! through this crate, so none of them has a copy of its rules.

mod agent_graph;
mod changed_paths;
mod concept_name;
mod contents;
mod dates;
mod files;
mod folder;
mod graph;
mod held_rows;
mod holders;
mod keyed_lists;
mod message;
mod named_by;
mod names;
mod note;
mod open;
mod order;
mod parts;
mod producer;
mod projects;
mod rows;
mod rows_cache;
mod search_facts;
mod sent;
mod splices;
mod tree;

pub use agent_graph::AgentGraphError;
pub use changed_paths::PathBatch;
pub use message::{
    FolderEvent, FolderFailure, FolderMessage, KeyedSplice, RowChanges, RowsPart, SavedTime, Splice,
};
// A note read for one answer, its saved text or a draft, is read by the rules its row is made by.
pub use note::{DefinitionPlace, document_row, excerpt};
pub use open::{Cancellation, OpenFolder, Receiver};
pub use producer::{ROW_MAKERS, producer_name};
pub use rows::{
    ConceptRow, DocumentRow, FolderCensus, FolderContents, FolderKind, FolderShape, MapPosition,
    NotMappedAreas, ProjectRow, ProjectTimeline, RelationRow, RelationType, SourceFileRow, TreeRow,
    TreeRowType, WalkNotice,
};
#[cfg(feature = "typescript")]
pub use rows::{FrontmatterDiagnostic, FrontmatterValue};
pub use rows_cache::{Kept, KeptValue, Looked, ROWS_NAMESPACE, RowStore};
pub use sent::{SentError, SentFile, SentFolder};
