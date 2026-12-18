//! The faked runtime's answer to `open_vault/tree_facts.rs`, from the folder it holds.

use folder_answers::tree_facts::{self, TreeFactsQuestion, TreeFactsReply};
use open_folder::OpenFolder;
use serde::Deserialize;

/// What an `open_vault_tree_facts` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct TreeFactsAsked {
    question: TreeFactsQuestion,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "every question of the held folder answers the same way"
)]
pub(super) fn tree_facts(
    folder: &mut OpenFolder,
    asked: TreeFactsAsked,
) -> Result<TreeFactsReply, &'static str> {
    Ok(tree_facts::tree_facts(folder, asked.question))
}
