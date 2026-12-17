//! The lists a folder is read as, each computed whole once and then only where a saved file changed
//! it. Nothing here reads a file: the holder of the folder hands over its rows and what changed of
//! them, and gets positions in those rows back. See `README.md` for what each list costs.

// Lints that catch a wasted copy, a needless allocation or a value built when it is not used;
// kept on here for good.
#![warn(
    clippy::redundant_clone,
    clippy::assigning_clones,
    clippy::needless_collect,
    clippy::format_push_string,
    clippy::format_collect,
    clippy::or_fun_call,
    clippy::large_stack_arrays,
    clippy::implicit_clone,
    clippy::option_option,
    clippy::needless_pass_by_ref_mut
)]
mod concepts;
mod documents;
mod library;
mod name_order;
mod splice;

pub use concepts::{
    CensusRow, Concept, ConceptGraph, ConceptKind, ConceptsTouched, Crossing, IndexRow, IndexTree,
    MapCensus, ProjectMetrics, RealmLedger, Relation, RelationKind, capabilities_under, degrees,
    domain_census, map_census, nearest_domains, project_metrics, realm_ledger,
};
pub use documents::{
    Collection, CollectionCounts, Document, DocumentTree, FolderContents, FolderDocuments,
    FolderKind, FolderShape, FolderSplices, RelatedDocument, RelatedDocuments, RelatedReason,
    RelatedTo, TreeEntry, TreeEntryKind, TreeGroup, TreeOrder, TreeSort, document_address,
    tag_index,
};
pub use library::{
    AgentFinding, AgentFindings, ReaderClock, SourceDoubt, SourceGroup, SourceGroupKey,
    SourceGrouping, SourceGroups, SourceRow, SourceSort, SourceSortColumn, SourceState,
    SourceTableRow, SourcesShape, WikiEntry, WikiGroup, WikiGroupView, WikiIndex, WikiPage,
    WikiReason, WriteUpLink, agent_findings, recorded_instant_ms, source_doubts, source_table,
};
pub use name_order::NameOrder;
pub use splice::Splice;
