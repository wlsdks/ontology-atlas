//! The faked runtime's answer to `open_vault/document.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_document` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct DocumentAsked {}

pub(super) fn document(
    _folder: &mut OpenFolder,
    _asked: DocumentAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
