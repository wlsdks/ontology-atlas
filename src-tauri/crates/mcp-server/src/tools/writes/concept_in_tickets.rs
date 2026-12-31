//! The tickets that name a concept by a slug it had before a rename or a merge.

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::Duration;

use vault_document::frontmatter::Frontmatter;
use work_tickets::{ConceptUid, NewestTickets, NotWritten, WithoutUids};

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

/// Longest an answer waits for the tickets. A concept that many of them name takes seconds.
const LONGEST_WAIT: Duration = Duration::from_millis(250);

/// The older tickets that name a concept, found and written beside the change of the map, so that it waits
/// for no file of them.
pub struct OlderTickets {
    were: Sender<Vec<ConceptUid>>,
    map_is_changed: Sender<()>,
    written: Receiver<Result<(), NotWritten>>,
    slug: Option<String>,
}

impl OlderTickets {
    /// To be asked before the map is read. Dropped without [`Self::follow`] it writes nothing.
    pub fn look_for(permit: &Permit<'_>) -> Self {
        let vault = permit.context().config().vault_root.clone();
        let (were, names) = channel::<Vec<ConceptUid>>();
        let (map_is_changed, go_on) = channel();
        let (say, written) = channel();
        std::thread::spawn(move || {
            let newest = NewestTickets::beside(&vault);
            let Ok(were) = names.recv() else {
                return;
            };
            let found = newest.map(|newest| newest.without_uids(were));
            if go_on.recv().is_ok() {
                // Nobody listens where the answer did not wait.
                let _answered = say.send(found.and_then(WithoutUids::keep));
            }
        });
        Self {
            were,
            map_is_changed,
            written,
            slug: None,
        }
    }

    /// The concept that is about to change; without a uid no ticket can be told of it.
    pub fn name(&mut self, were: Vec<ConceptUid>) {
        self.slug = were.first().map(|one| one.slug().to_string());
        if self.slug.is_some() {
            let _the_answer_says_it = self.were.send(were);
        }
    }

    /// Has them follow the concept, once the map is changed.
    pub fn follow(self) -> Following {
        let _the_answer_says_it = self.map_is_changed.send(());
        Following {
            written: self.written,
            slug: self.slug,
        }
    }
}

pub struct Following {
    written: Receiver<Result<(), NotWritten>>,
    slug: Option<String>,
}

impl Following {
    /// What to warn of; the change of the map stands either way.
    pub fn warning(self) -> Option<String> {
        let slug = self.slug?;
        let why = match self.written.recv_timeout(LONGEST_WAIT) {
            Ok(written) => written.err()?.to_string(),
            Err(RecvTimeoutError::Timeout) => {
                return Some(format!(
                    "The map was changed. Older tickets that name \"{slug}\" are still being told; one this server does not reach before it ends keeps the old name."
                ));
            }
            Err(RecvTimeoutError::Disconnected) => "they could not be read".to_string(),
        };
        Some(format!(
            "The map was changed, but older tickets that name \"{slug}\" may not follow it: {why}."
        ))
    }
}
