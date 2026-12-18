//! What the lines about the folder held carry beside `at`, as the app's commands take it. The
//! answers are `folder-answers`'s own.

use folder_answers::graph::{ChangesQuestion, ReachQuestion};
use folder_answers::library::{HeldNotes, Libraries, LibraryQuestion, LibraryReader, LibraryReply};
use folder_answers::tree_facts::TreeFactsQuestion;
use folder_answers::validation::ValidationQuestion;
use serde::Deserialize;

static LIBRARIES: Libraries = Libraries::new();

#[derive(Debug, Deserialize)]
pub(super) struct ReachAsked {
    pub(super) question: ReachQuestion,
}

#[derive(Debug, Deserialize)]
pub(super) struct ChangesAsked {
    pub(super) question: ChangesQuestion,
}

#[derive(Debug, Deserialize)]
pub(super) struct TreeFactsAsked {
    pub(super) question: TreeFactsQuestion,
}

#[derive(Debug, Deserialize)]
pub(super) struct ValidationAsked {
    pub(super) ask: ValidationQuestion,
}

#[derive(Debug, Deserialize)]
pub(super) struct LineCiteAsked {
    pub(super) slug: String,
}

#[derive(Debug, Deserialize)]
pub(super) struct LibraryAsked {
    reader: LibraryReader,
    question: LibraryQuestion,
}

/// `stale-revision` when a newer question of the same folder was answered first.
pub(super) fn library(held: HeldNotes, asked: LibraryAsked) -> Result<LibraryReply, &'static str> {
    LIBRARIES
        .answer(held, &asked.reader, asked.question)
        .map_err(|_| "stale-revision")
}
