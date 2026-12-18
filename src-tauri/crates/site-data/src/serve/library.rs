//! The faked runtime's answer to `open_vault/library.rs`, from the folder it holds.

use folder_answers::library::{HeldNotes, Libraries, LibraryQuestion, LibraryReader, LibraryReply};
use open_folder::OpenFolder;
use serde::Deserialize;

static LIBRARIES: Libraries = Libraries::new();

/// What an `open_vault_library` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct LibraryAsked {
    reader: LibraryReader,
    question: LibraryQuestion,
}

pub(super) fn library(
    folder: &mut OpenFolder,
    asked: LibraryAsked,
) -> Result<LibraryReply, &'static str> {
    LIBRARIES
        .answer(HeldNotes::of(folder), &asked.reader, asked.question)
        .map_err(|_| "stale-revision")
}
