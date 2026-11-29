//! How an undo puts a file back. The app passes its own confined writer, the one a person's edit
//! goes through, so an undo can reach no file a person could not.

pub trait VaultWriter {
    /// Replaces or creates the file at the vault-relative `path` with `bytes`, creating its folder.
    fn write(&self, path: &str, bytes: &[u8]) -> Result<(), String>;
    /// Deletes the file at the vault-relative `path`; a file already gone is no error.
    fn remove(&self, path: &str) -> Result<(), String>;
}
