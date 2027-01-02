//! What a crate's tests get under the name `tempfile`: the crate of that name, whose folders are
//! looked through as they go. A file name Windows cannot have fails the test on the computer it was
//! written on, and not first in the Windows run of `main`.

#[cfg(not(windows))]
mod looked_through;
#[cfg(not(windows))]
mod names;

#[cfg(not(windows))]
pub use looked_through::{Builder, TempDir, allow_names_windows_cannot_have, tempdir, tempdir_in};
#[cfg(windows)]
pub use tempfile::{Builder, TempDir, tempdir, tempdir_in};
pub use tempfile::{NamedTempFile, PersistError, TempPath, tempfile, tempfile_in};
