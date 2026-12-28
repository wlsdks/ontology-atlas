//! The faked runtime's answers about texts and folders no window holds: `granted-vault/src/note_texts.rs`,
//! `granted-vault/src/operations/vault_open_lines.rs`, `vault-screens/src/open_vault/recorded_unknowns.rs`, `vault-screens/src/open_vault/for_you.rs`, `vault-screens/src/open_vault/document_answers.rs`,
//! `library/round_texts.rs` and `vault-screens/src/open_vault/listed_folder.rs`, by the code those commands call.

use std::convert::Infallible;

use folder_answers::listed_folder::{ListedFolder, read_listed_folder};
use folder_answers::note_texts::{NoteText, note_text};
use folder_answers::picked_folder::{PickedFolder, read_picked_folder};
use folder_answers::project_outline::{OutlineOf, ProjectOutline, read_project_outline};
use open_folder::{SentFile, SentFolder};
use vault_document::{
    DocumentAnswers, ForYouRows, OpenLines, RecordedUnknowns, SettledAnswer, document_answers_in,
    for_you_rows_in, open_lines_in, recorded_unknowns_in, settled_answers_in,
};
use wiki_pages::{RoundText, round_text};

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn note_texts(texts: &[String]) -> Result<Vec<NoteText>, Infallible> {
    Ok(texts.iter().map(|text| note_text(text)).collect())
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn unknowns(notes: Vec<(String, String)>) -> Result<RecordedUnknowns, Infallible> {
    Ok(recorded_unknowns_in(notes))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn open(notes: Vec<(String, String)>, locale: &str) -> Result<OpenLines, Infallible> {
    Ok(open_lines_in(notes, locale))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn for_you(
    notes: Vec<(String, String)>,
    locale: &str,
    answered: &[String],
) -> Result<ForYouRows, Infallible> {
    Ok(for_you_rows_in(notes, locale, answered))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn document_answers(text: &str) -> Result<Option<DocumentAnswers>, Infallible> {
    Ok(document_answers_in(text))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn settled(
    notes: &[(String, String)],
    locale: &str,
) -> Result<Vec<SettledAnswer>, Infallible> {
    Ok(settled_answers_in(notes, locale))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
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

pub(super) fn picked_folder(files: &[SentFile]) -> Result<PickedFolder, String> {
    let folder = SentFolder::new(files).map_err(|error| error.to_string())?;
    Ok(read_picked_folder(folder.root()))
}

pub(super) fn project_outline(files: &[SentFile], of: OutlineOf) -> Result<ProjectOutline, String> {
    let folder = SentFolder::new(files).map_err(|error| error.to_string())?;
    Ok(read_project_outline(folder.root(), of))
}
