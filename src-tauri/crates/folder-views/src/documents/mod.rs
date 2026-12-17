//! The lists read from the folder's notes: which collection each belongs to, what the folder as a
//! whole is, the documents tree in its orders, and the notes about a project.

mod address;
mod collections;
mod related;
mod tree_order;

pub use address::document_address;
pub use collections::{
    Collection, CollectionCounts, FolderContents, FolderDocuments, FolderKind, FolderShape,
    tag_index,
};
pub use related::{RelatedDocument, RelatedDocuments, RelatedReason, RelatedTo};
pub use tree_order::{
    DocumentTree, FolderSplices, TreeEntry, TreeEntryKind, TreeGroup, TreeOrder, TreeSort,
};

use vault_document::frontmatter::Frontmatter;

/// A note as the folder lists it.
#[derive(Debug, Clone, Copy)]
pub struct Document<'a, Text> {
    /// The path without `.md`.
    pub slug: &'a str,
    pub path: &'a str,
    pub title: &'a str,
    /// What it says it is: its description, else its first paragraph, else empty.
    pub summary: &'a str,
    pub tags: &'a [Text],
    pub links_out: &'a [Text],
    pub frontmatter: &'a Frontmatter,
}
