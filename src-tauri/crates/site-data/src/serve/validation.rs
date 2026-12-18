//! The faked runtime's answer to `open_vault/validation.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_validation` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ValidationAsked {}

pub(super) fn validation(
    _folder: &mut OpenFolder,
    _asked: ValidationAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `open_vault_line_cite` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct LineCiteAsked {}

pub(super) fn line_cite(
    _folder: &mut OpenFolder,
    _asked: LineCiteAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
