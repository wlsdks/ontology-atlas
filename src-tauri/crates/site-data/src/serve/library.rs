//! The faked runtime's answer to `open_vault/library.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_library` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct LibraryAsked {}

pub(super) fn library(_folder: &mut OpenFolder, _asked: LibraryAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
