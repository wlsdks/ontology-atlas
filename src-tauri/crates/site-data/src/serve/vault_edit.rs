//! The faked runtime's answer to the editor's saves, as the app's command gives it.
//! Registered ahead of the build; every line is answered `not-built` until it is.

use serde::Deserialize;
// Linked ahead of the build so the registries need no edit; the build replaces this line.
use vault_edit as _;

const NOT_BUILT: &str = "not-built";

/// What a `vault_edit_frontmatter` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct FrontmatterAsked {}

pub(super) fn frontmatter(_asked: FrontmatterAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `vault_edit_body` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct BodyAsked {}

pub(super) fn body(_asked: BodyAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `vault_edit_new_file` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct NewFileAsked {}

pub(super) fn new_file(_asked: NewFileAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `vault_edit_rename` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct RenameAsked {}

pub(super) fn rename(_asked: RenameAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `vault_edit_slug` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct SlugAsked {}

pub(super) fn slug(_asked: SlugAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
