//! The note kept beside an edge in `relation_notes`: what a write would replace of it, and what an
//! answer says of a note that goes.

use vault_edit::{HeldNote, TakenText};

use super::removed_file::{numbered, too_much_to_give_back};
use super::write_guard::Replaced;
use crate::error::ToolError;

/// What sending `why` about `target` replaces of `held`, the notes the node has about it: `None`
/// when there is none, or when it says the same.
pub fn replaced_note(held: &[HeldNote], target: &str, why: &str) -> Option<Replaced> {
    let held = note_to_set(held, target)?;
    (!held.text.is_empty() && held.text != why).then(|| Replaced::Note(target.to_string()))
}

/// The held note a new one about `target` takes the place of: the one under its slug, else the
/// first under another name of the node.
pub fn note_to_set<'a>(held: &'a [HeldNote], target: &str) -> Option<&'a HeldNote> {
    held.iter()
        .find(|note| note.name == target)
        .or_else(|| held.first())
}

/// The whole text of `notes`, as an answer gives back what a write took away.
pub fn texts_of(notes: &[HeldNote]) -> Option<String> {
    let texts: Vec<&str> = notes
        .iter()
        .map(|note| note.text.as_str())
        .filter(|text| !text.is_empty())
        .collect();
    (!texts.is_empty()).then(|| texts.join("\n"))
}

/// What the answer says, in a preview too, of the comments that go with a note of `slug`.
pub fn comments_notice(slug: &str, taken: &[TakenText]) -> Result<Option<String>, ToolError> {
    if let Some(refusal) = too_much_to_give_back(slug, taken) {
        return Err(refusal);
    }
    Ok((!taken.is_empty()).then(|| {
        format!(
            "The note that goes takes the comments below out of {slug}.md. Tell the human, or keep what still matters in another note.\n{}",
            numbered(taken)
        )
    }))
}
