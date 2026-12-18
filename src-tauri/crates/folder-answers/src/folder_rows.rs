//! The rows of the held folder at one revision, shared with it.

use std::sync::Arc;

use open_folder::{ConceptRow, DocumentRow, OpenFolder, RelationRow};

/// What a question about the folder's notes and graph reads, taken in the folder's turn and
/// answered from after it.
#[derive(Debug)]
pub struct FolderRows {
    notes: Vec<Arc<DocumentRow>>,
    concepts: Vec<Arc<ConceptRow>>,
    relations: Vec<Arc<RelationRow>>,
}

impl FolderRows {
    /// O(rows), one pointer each.
    pub fn of(folder: &OpenFolder) -> Self {
        Self {
            notes: folder.notes().to_vec(),
            concepts: folder.concepts().to_vec(),
            relations: folder.relations().to_vec(),
        }
    }

    pub(crate) fn notes(&self) -> &[Arc<DocumentRow>] {
        &self.notes
    }

    pub(crate) fn concepts(&self) -> &[Arc<ConceptRow>] {
        &self.concepts
    }

    pub(crate) fn relations(&self) -> &[Arc<RelationRow>] {
        &self.relations
    }
}
