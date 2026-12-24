//! Where the tests of this crate read. They hold rules to the text and the manifests of every crate and
//! use none of them.

use std::path::PathBuf;

/// The repository of this run. CI starts these tests as programs that an earlier run compiled, so the
/// folder is asked for when they run: the one `env!` keeps is where they were compiled, and rules held
/// to that tree would pass whatever this checkout says. Cargo and `scripts/ci/source-rules.mjs` set it.
///
/// # Panics
///
/// When nobody says where this crate lies, rather than read some other tree.
pub fn checkout() -> PathBuf {
    let here = std::env::var_os("CARGO_MANIFEST_DIR");
    #[expect(clippy::expect_used, reason = "only tests call it")]
    let mut folder = PathBuf::from(here.expect("CARGO_MANIFEST_DIR names this crate's folder"));
    for _ in 0..3 {
        folder.pop();
    }
    folder
}
