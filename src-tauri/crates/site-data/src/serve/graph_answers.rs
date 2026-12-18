//! The faked runtime's answer to `open_vault/graph_answers.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_reach` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ReachAsked {}

pub(super) fn reach(_folder: &mut OpenFolder, _asked: ReachAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `open_vault_health` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct HealthAsked {}

pub(super) fn health(_folder: &mut OpenFolder, _asked: HealthAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}

/// What a `open_vault_changes` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ChangesAsked {}

pub(super) fn changes(_folder: &mut OpenFolder, _asked: ChangesAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
