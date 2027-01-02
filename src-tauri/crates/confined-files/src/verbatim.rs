//! The real path as `std::fs::canonicalize` spells it: on Windows `\\?\C:\…`, which `Path` never
//! compares equal to the plain `C:\…`. A vault session's folder (`granted_vault::GrantedVault`),
//! the edit check (`resolve_for_comparison`), a fix's places and the digests saved from them are
//! spelled this way, so a path compared with one of them, or keyed or digested beside them, is
//! too. A path handed to Git, Node or another program, or compared only with others resolved in
//! the same place, takes [`crate::real_path`], which gives the plain spelling where one
//! names the same file. Elsewhere the two are the same call.

use std::io;
use std::path::{Path, PathBuf};

/// `std::fs::canonicalize`, which the app's `clippy.toml` refuses so that each caller chooses its
/// spelling: the one call of the long one, for paths compared with others spelled so.
pub fn canonicalize(path: impl AsRef<Path>) -> io::Result<PathBuf> {
    std::fs::canonicalize(path)
}

/// `canonical` as [`crate::real_path`] spells the same place: what a connection records of a folder and
/// takes its digest of, and what a person and another program are told.
pub fn as_recorded(canonical: &Path) -> &Path {
    dunce::simplified(canonical)
}

/// `path` as `canonicalize` spelled it while it was there: what Atlas keeps of a folder is named by
/// that spelling, so a folder that is gone is still found by it.
pub fn as_once_canonical(path: &Path) -> PathBuf {
    canonicalize(path).unwrap_or_else(|_| crate::verbatim_path(path).into_owned())
}
