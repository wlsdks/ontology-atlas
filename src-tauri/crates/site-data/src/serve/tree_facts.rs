//! The faked runtime's answer to `open_vault/tree_facts.rs`, from the folder it holds. Registered
//! ahead of the build; every line is answered `not-built` until it is.

use open_folder::OpenFolder;
use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What a `open_vault_tree_facts` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct TreeFactsAsked {}

pub(super) fn tree_facts(
    _folder: &mut OpenFolder,
    _asked: TreeFactsAsked,
) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
