//! The graph an agent is answered from, for the folder as it is held: `ontology-graph`'s compile of
//! the same notes, by the reader and the rule the MCP server uses. It is made when first asked for,
//! and each later ask patches it with the notes that changed.

use std::collections::HashMap;

use confined_files::VaultRoot;
use ontology_graph::{CompiledGraph, IdentityError, compile, recompile};
use vault_document::{DocumentCache, FileReadError, LoadedDocument, LoadedVault};

use crate::rows::DocumentRow;

/// Why the folder has no such graph now.
#[derive(Debug, thiserror::Error)]
pub enum AgentGraphError {
    #[error("the folder is not read yet, or can no longer be read")]
    NotHeld,
    /// A file changed since the revision held; the watcher's next batch brings it.
    #[error("the files moved on from the revision held")]
    Stale,
    #[error(transparent)]
    Read(#[from] FileReadError),
    /// A node without a `uid`, or two that share one.
    #[error(transparent)]
    Identity(#[from] IdentityError),
}

#[derive(Default)]
pub(crate) struct AgentGraph {
    cache: DocumentCache,
    compiled: Option<(CompiledGraph, Vec<LoadedDocument>)>,
}

impl AgentGraph {
    /// The graph of exactly `notes`. O(files) looks at their stamps and the bytes of the changed
    /// ones, then the patch (`recompile`).
    pub fn of(
        &mut self,
        root: &VaultRoot,
        notes: &[std::sync::Arc<DocumentRow>],
    ) -> Result<&CompiledGraph, AgentGraphError> {
        let vault = LoadedVault::load(root, &self.cache)?;
        if !says_the_same(vault.documents(), notes) {
            return Err(AgentGraphError::Stale);
        }
        let graph = match self.compiled.take() {
            Some((graph, documents)) => recompile(graph, documents, vault.documents())?,
            None => compile(vault.documents())?,
        };
        let held = self.compiled.insert((graph, vault.documents().to_vec()));
        Ok(&held.0)
    }
}

/// Whether the two reads hold the same notes with the same frontmatter, all a graph is made of.
fn says_the_same(documents: &[LoadedDocument], notes: &[std::sync::Arc<DocumentRow>]) -> bool {
    let by_slug: HashMap<&str, &DocumentRow> =
        notes.iter().map(|note| (&*note.slug, &**note)).collect();
    documents.len() == notes.len()
        && documents.iter().all(|document| {
            by_slug
                .get(document.slug())
                .is_some_and(|note| note.frontmatter == *document.frontmatter())
        })
}
