//! The tickets that name a concept by a slug it had before a rename or a merge.

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::Duration;

use vault_document::NoteBefore;
use vault_document::frontmatter::Frontmatter;
use work_tickets::{ConceptUid, NewestTickets, NotWritten, WithoutUids};

use super::vault_view::VaultView;
use crate::write_checkpoint::Permit;

/// The slugs `disk_slug`'s note is found by, each with its uid. To be asked before the note goes.
pub fn uids_of(view: &VaultView<'_>, disk_slug: &str, fields: &Frontmatter) -> Vec<ConceptUid> {
    let note = NoteBefore {
        file: disk_slug,
        stated: fields.text("slug"),
        uid: fields.text("uid"),
    };
    let others = view.documents().iter();
    let told = note.told_by_uid(others.filter(|other| other.slug() != disk_slug));
    let Some((slugs, uid)) = told else {
        return Vec::new();
    };
    let slugs = slugs.into_iter();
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
