//! The real path as `std::fs::canonicalize` spells it: on Windows `\\?\C:\…`, which `Path` never
//! compares equal to the plain `C:\…`. A vault session's folder (`vault::scope::canonical_root`),
//! the edit check (`resolve_for_comparison`), a fix's places and the digests saved from them are
//! spelled this way, so a path compared with one of them, or keyed or digested beside them, is
//! too. A path handed to Git, Node or another program, or compared only with others resolved in
//! the same place, takes `confined_files::real_path`, which gives the plain spelling where one
//! names the same file. Elsewhere the two are the same call.

use std::io;
use std::path::{Path, PathBuf};

/// `std::fs::canonicalize`, which `clippy.toml` refuses everywhere else so that each caller
/// chooses its spelling.
#[expect(
    clippy::disallowed_methods,
    reason = "the one call of the long spelling, for paths compared with others spelled so"
)]
pub(crate) fn canonicalize(path: impl AsRef<Path>) -> io::Result<PathBuf> {
    std::fs::canonicalize(path)
}

/// `path` as `canonicalize` spelled it while it was there: what Atlas keeps of a folder is named by
/// that spelling, so a folder that is gone is still found by it.
pub(crate) fn as_once_canonical(path: &Path) -> PathBuf {
    canonicalize(path).unwrap_or_else(|_| ::confined_files::verbatim_path(path).into_owned())
}
