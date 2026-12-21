//! The vault a read tool answers from, for the call: each file is read again unless it is as an
//! earlier call read it (see `vault_document::DocumentCache`), so a file changed behind the server
//! is seen by the next call.

use confined_files::VaultRoot;
use vault_document::{DocumentCache, FileReadError, LoadedVault};

use crate::dispatch::CallContext;
use crate::error::ToolError;

pub struct ReadVault {
    pub root: VaultRoot,
    pub vault: LoadedVault,
}

pub fn read_vault(context: &CallContext<'_>) -> Result<ReadVault, ToolError> {
    let root = open_root(context)?;
    let vault = load_vault(&root, context.documents())?;
    Ok(ReadVault { root, vault })
}

/// Every document of the vault through `cache`, as reads and writes both load it. A test build can
/// make it meet a note another program is saving (`planted_edits`).
pub fn load_vault(root: &VaultRoot, cache: &DocumentCache) -> Result<LoadedVault, FileReadError> {
    #[cfg(feature = "test-hooks")]
    if let Some(slug) = crate::planted_edits::note_saved_while_read() {
        return Err(FileReadError::Changed { slug });
    }
    LoadedVault::load(root, cache)
}

/// The vault folder alone, for a call that reads only the files it names.
pub fn open_root(context: &CallContext<'_>) -> Result<VaultRoot, ToolError> {
    VaultRoot::open(&context.config().vault_root)
        .map_err(|error| ToolError::failed(error.to_string()))
}
