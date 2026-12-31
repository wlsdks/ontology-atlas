//! What the app read of the Git history behind a folder, as text its writer understands: one entry of
//! the search index's `meta`. It has no file of its own, so that whatever ends an index ends it too, in
//! a build that does not know of it as well.

use std::path::Path;

use crate::lifecycle::{
    META_GIT_HISTORY, open_reader, open_writer, read_meta, try_lock_writer, write_meta,
};
use crate::{Result, canonical_vault_root, index_dir};

/// Many times what this repository's 27,000 commits and 440 cited files take, about 110 KB.
const MAX_BYTES: usize = 8 * 1024 * 1024;

/// What was last written for the folder at `root`; `None` when it has no index or none was written.
pub fn read_kept_history(root: &Path) -> Result<Option<String>> {
    let dir = index_dir(&canonical_vault_root(root)?)?;
    let Some(conn) = open_reader(&dir)? else {
        return Ok(None);
    };
    Ok(read_meta(&conn, META_GIT_HISTORY)?)
}

/// Puts `history` in the place of what was written before, and answers whether it did. It does not for a
/// folder with no index, one whose index is being written now, and a text over [`MAX_BYTES`].
pub fn write_kept_history(root: &Path, history: &str) -> Result<bool> {
    let root = canonical_vault_root(root)?;
    let dir = index_dir(&root)?;
    if history.len() > MAX_BYTES {
        return Ok(false);
    }
    let Some(_lock) = try_lock_writer(&dir)? else {
        return Ok(false);
    };
    // Under the lock no Delete runs; without an index here now, a writer would make an empty one.
    if open_reader(&dir)?.is_none() {
        return Ok(false);
    }
    let (conn, _) = open_writer(&dir, &root.to_string_lossy())?;
    write_meta(&conn, META_GIT_HISTORY, history)?;
    Ok(true)
}
