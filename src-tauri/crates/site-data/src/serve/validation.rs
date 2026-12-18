//! The faked runtime's answer to `open_vault/validation.rs`, from the folder it holds.

use folder_answers::validation::{self, CodeEntry, ValidationAnswer, ValidationQuestion};
use open_folder::OpenFolder;
use serde::Deserialize;

/// What a `open_vault_validation` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ValidationAsked {
    ask: ValidationQuestion,
}

pub(super) fn validation(
    folder: &mut OpenFolder,
    asked: ValidationAsked,
) -> Result<ValidationAnswer, &'static str> {
    validation::ask(folder, asked.ask).answer()
}

/// What a `open_vault_line_cite` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct LineCiteAsked {
    slug: String,
}

pub(super) fn line_cite(
    folder: &mut OpenFolder,
    asked: LineCiteAsked,
) -> Result<Option<CodeEntry>, &'static str> {
    Ok(validation::ask_code_entry(folder, &asked.slug)?.answer())
}
