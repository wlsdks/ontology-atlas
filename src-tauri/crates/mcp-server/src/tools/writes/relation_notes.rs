//! The note kept beside an edge in `relation_notes`: what a write would replace of it, and what an
//! answer says of a note that goes.

use vault_edit::HeldNote;

use super::write_guard::Replaced;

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
