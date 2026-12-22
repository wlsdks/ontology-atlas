//! How an undo puts a file back. The app passes its own confined writer, the one a person's edit
//! goes through, so an undo can reach no file a person could not.

pub trait VaultWriter {
    /// Replaces or creates the file at the vault-relative `path` with exactly `bytes`, creating its
    /// folder. With `mode` the file gets those permission bits; without, a replaced file keeps its
    /// own. `replaces` is what the file must hold when it is replaced, `None` for a name nothing may
    /// be at; anything else there is someone's save, so the write fails and leaves it.
    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        mode: Option<u32>,
        replaces: Option<&[u8]>,
    ) -> Result<(), String>;
    /// Deletes the file at the vault-relative `path`, only while it holds `replaces`; a file already
    /// gone is no error.
    fn remove(&self, path: &str, replaces: &[u8]) -> Result<(), String>;
    /// The person typed words for the file at `path` that it does not hold yet. A file the turn
    /// made stays while they do: taken away, it would leave them no document to be saved into.
    fn holds_unsaved_words(&self, path: &str) -> bool;
}
