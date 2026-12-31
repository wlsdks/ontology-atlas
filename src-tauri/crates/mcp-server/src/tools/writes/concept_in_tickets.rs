//! The tickets that name a concept by a slug it had before a rename or a merge.

use vault_document::frontmatter::Frontmatter;
use work_tickets::{ConceptUid, TicketStore};

use super::vault_view::VaultView;
use crate::write_checkpoint::Permit;

/// The slugs `disk_slug`'s note is found by, each with its uid; none for a note without a valid one and for
/// one whose uid another note has too.
/// To be asked before the note goes.
pub fn uids_of(view: &VaultView<'_>, disk_slug: &str, fields: &Frontmatter) -> Vec<ConceptUid> {
    let Some(uid) = fields.text("uid") else {
        return Vec::new();
    };
    let others = || {
        let notes = view.documents().iter();
        notes.filter(|note| note.slug() != disk_slug)
    };
    if others().any(|note| note.frontmatter().text("uid") == Some(uid)) {
        return Vec::new();
    }
    let stated = fields.text("slug").map(answer_format::whitespace::trim);
    // Another note's file, or another note that states the same, may be the one that is meant.
    let is_of_another = |stated: &str| {
        let states = |it: &str| answer_format::whitespace::trim(it) == stated;
        others().any(|note| {
            let its = note.frontmatter().text("slug");
            note.slug() == stated || its.is_some_and(states)
        })
    };
    let stated = stated.filter(|stated| *stated != disk_slug && !is_of_another(stated));
    let slugs = std::iter::once(disk_slug).chain(stated);
    slugs.filter_map(|slug| ConceptUid::of(slug, uid)).collect()
}

/// Writes `were` into the tickets of the vault's repository that do not say yet which concept they mean,
/// so that they follow it. The change of the map stands either way: the answer is what to warn of.
pub fn keep_in_tickets(permit: &Permit<'_>, were: &[ConceptUid]) -> Option<String> {
    let vault = &permit.context().config().vault_root;
    let refused = TicketStore::keep_uids_in_tickets_of(vault, were).err()?;
    let slug = were.first()?.slug();
    Some(format!(
        "The map was changed, but older tickets that name \"{slug}\" may not follow it: {refused}."
    ))
}
