//! `read_round_texts`: the page texts an unattended pass over the library holds, judged before and
//! after it writes them. Nothing is read from or written to the disk.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use wiki_pages::{RoundText, round_text};

/// One answer per page, in order: its text and the text the pass found, `null` for a new page.
#[tauri::command(async)]
pub(crate) fn read_round_texts(pages: Vec<(String, Option<String>)>) -> Vec<RoundText> {
    pages
        .iter()
        .map(|(text, before)| round_text(text, before.as_deref()))
        .collect()
}

#[cfg(test)]
#[path = "round_texts/bindings_tests.rs"]
mod bindings_tests;
