//! The tickets that name a concept by a slug it had before a rename or a merge.

use std::thread::JoinHandle;

use vault_document::frontmatter::Frontmatter;
use work_tickets::{ConceptUid, NotWritten, WithoutUids};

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
        let says_it = |it: &str| answer_format::whitespace::trim(it) == stated;
        others().any(|note| {
            let its = note.frontmatter().text("slug");
            note.slug() == stated || its.is_some_and(says_it)
        })
    };
    let stated = stated.filter(|stated| *stated != disk_slug && !is_of_another(stated));
    let slugs = std::iter::once(disk_slug).chain(stated);
    slugs.filter_map(|slug| ConceptUid::of(slug, uid)).collect()
}

/// The older tickets that name a concept, looked for beside the change of the map so that it waits for no
/// file of them.
pub struct OlderTickets {
    slug: String,
    found: JoinHandle<Result<WithoutUids, NotWritten>>,
}

impl OlderTickets {
    /// `None` where `were` has no uid to tell them. To be asked once nothing refuses the change any more.
    pub fn look_for(permit: &Permit<'_>, were: Vec<ConceptUid>) -> Option<Self> {
        let slug = were.first()?.slug().to_string();
        let vault = permit.context().config().vault_root.clone();
        let found = std::thread::spawn(move || WithoutUids::of(&vault, were));
        Some(Self { slug, found })
    }

    /// Writes into those which concept they mean, so that they follow it. The change of the map stands
    /// either way: the answer is what to warn of.
    pub fn keep(self) -> Option<String> {
        let why = match self.found.join() {
            Ok(Ok(found)) => found.keep().err()?.to_string(),
            Ok(Err(why)) => why.to_string(),
            Err(_) => "they could not be read".to_string(),
        };
        let slug = self.slug;
        Some(format!(
            "The map was changed, but older tickets that name \"{slug}\" may not follow it: {why}."
        ))
    }
}
