//! The compiled graph a graph tool answers from. Compiling reads every node's frontmatter, so the
//! graph is kept beside the session's document cache and used again for as long as every document
//! it was compiled from is the very read the cache still holds: a file that changed, appeared or
//! went away gives the next call a new read, and with it a new compile, made from the old graph
//! when only a few files changed.

use std::sync::Arc;

use ontology_graph::CompiledGraph;
use vault_document::LoadedDocument;

use super::kept_for_reads::KeptForReads;
use super::read_vault::read_vault;
use crate::dispatch::CallContext;
use crate::error::ToolError;

/// The graph of one session's vault, compiled once for as long as the vault reads the same.
#[derive(Default)]
pub struct KeptGraph {
    kept: KeptForReads<CompiledGraph>,
}

impl KeptGraph {
    pub fn new() -> Self {
        Self::default()
    }

    /// The graph of the vault as it is now.
    pub fn read(&self, context: &CallContext<'_>) -> Result<Arc<CompiledGraph>, ToolError> {
        self.of(read_vault(context)?.vault.documents())
    }

    /// The graph of `documents`, the vault as this call read it: a call that reads the vault for
    /// more than the graph reads it once.
    pub fn of(&self, documents: &[LoadedDocument]) -> Result<Arc<CompiledGraph>, ToolError> {
        self.kept
            .try_of_from(documents, |stale| match stale {
                Some((previous_documents, previous)) => {
                    ontology_graph::recompile(previous, &previous_documents, documents)
                }
                None => ontology_graph::compile(documents),
            })
            .map_err(|error| ToolError::failed(error.to_string()))
    }
}
