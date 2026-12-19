//! The faked runtime's answers about texts and folders no window holds: `vault/note_texts.rs`,
//! `vault/recorded_unknowns.rs`, `vault/for_you.rs`, `library/round_texts.rs` and `open_vault/listed_folder.rs`, by the code those commands call.

use std::convert::Infallible;

use folder_answers::listed_folder::{read_listed_folder, ListedFolder};
use folder_answers::note_texts::{note_text, NoteText};
use open_folder::{SentFile, SentFolder};
use vault_document::{for_you_rows_in, recorded_unknowns_in, ForYouRows, RecordedUnknowns};
use wiki_pages::{round_text, RoundText};

pub(super) fn note_texts(texts: &[String]) -> Result<Vec<NoteText>, Infallible> {
    Ok(texts.iter().map(|text| note_text(text)).collect())
}

pub(super) fn unknowns(notes: Vec<(String, String)>) -> Result<RecordedUnknowns, Infallible> {
    Ok(recorded_unknowns_in(notes))
}

pub(super) fn for_you(
    notes: Vec<(String, String)>,
    locale: &str,
) -> Result<ForYouRows, Infallible> {
    Ok(for_you_rows_in(notes, locale))
}

pub(super) fn round_texts(
    pages: &[(String, Option<String>)],
) -> Result<Vec<RoundText>, Infallible> {
    Ok(pages
        .iter()
        .map(|(text, before)| round_text(text, before.as_deref()))
        .collect())
}

pub(super) fn listed_folder(files: &[SentFile]) -> Result<ListedFolder, String> {
    let folder = SentFolder::new(files).map_err(|error| error.to_string())?;
    read_listed_folder(folder.root().clone()).map_err(str::to_string)
}
