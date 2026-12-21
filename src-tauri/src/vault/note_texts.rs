//! `read_note_texts`: texts a screen holds, read as the notes they would be. Nothing is read from or
//! written to the disk.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use folder_answers::note_texts::{NoteText, note_text};

/// In the order given. O(bytes).
#[tauri::command(async)]
pub(crate) fn read_note_texts(texts: Vec<String>) -> Vec<NoteText> {
    texts.iter().map(|text| note_text(text)).collect()
}
