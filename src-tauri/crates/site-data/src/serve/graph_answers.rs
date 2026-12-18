//! The faked runtime's answer to `open_vault/graph_answers.rs`, from the folder it holds.

use folder_answers::graph::{
    self, ChangesAnswer, ChangesQuestion, FolderHealthAnswer, ReachAnswer, ReachQuestion,
};
use open_folder::OpenFolder;
use serde::Deserialize;

/// What a `open_vault_reach` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ReachAsked {
    question: ReachQuestion,
}

pub(super) fn reach(
    folder: &mut OpenFolder,
    asked: ReachAsked,
) -> Result<ReachAnswer, &'static str> {
    Ok(graph::reach(folder, &asked.question))
}

/// What a `open_vault_health` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct HealthAsked {}

pub(super) fn health(
    folder: &mut OpenFolder,
    _asked: HealthAsked,
) -> Result<FolderHealthAnswer, &'static str> {
    Ok(graph::health(folder.notes()))
}

/// What a `open_vault_changes` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct ChangesAsked {
    question: ChangesQuestion,
}

pub(super) fn changes(
    folder: &mut OpenFolder,
    asked: ChangesAsked,
) -> Result<ChangesAnswer, &'static str> {
    Ok(graph::changes(folder, asked.question))
}
