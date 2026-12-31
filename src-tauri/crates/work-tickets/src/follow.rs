//! How a ticket follows a concept to the name it has now. A ticket names concepts by slug, which a rename,
//! another kind or a merge changes; the `uid:` of the concept, written beside, stays.

use std::collections::HashSet;
use std::fmt;
use std::path::Path;
use std::time::{Duration, Instant};

use uuid::Uuid;

use crate::scope::Scope;
use crate::store::{NotWritten, TicketStore};
use crate::ticket::Ticket;

/// A rename waits no longer for Git to say whose tickets they are.
const GIT_ANSWERS: Duration = Duration::from_millis(2500);

/// Which concept a slug of a ticket meant as it was written: `capabilities/cart 01890f3e-…`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConceptUid {
    slug: String,
    uid: String,
}

impl ConceptUid {
    /// `None` where a ticket would read `slug` as no concept, or `uid` is not written as one.
    pub fn of(slug: &str, uid: &str) -> Option<Self> {
        let Some(Scope::Concept(slug)) = Scope::of(slug) else {
            return None;
        };
        let is_uid = Uuid::try_parse(uid).is_ok_and(|read| read.hyphenated().to_string() == uid);
        is_uid.then(|| Self {
            slug,
            uid: uid.to_string(),
        })
    }

    /// A slug may have a space in it, and a uid has none.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let (slug, uid) = text.rsplit_once(' ')?;
        Self::of(slug.trim_end(), uid)
    }

    pub fn slug(&self) -> &str {
        &self.slug
    }

    pub fn uid(&self) -> &str {
        &self.uid
    }
}

impl fmt::Display for ConceptUid {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} {}", self.slug, self.uid)
    }
}

impl Ticket {
    /// Every place it names, in any of its lists.
    fn places(&self) -> impl Iterator<Item = &Scope> {
        let widened = self.widened.iter().flat_map(|more| &more.may_change);
        self.may_change
            .iter()
            .chain(&self.must_not_change)
            .chain(widened)
    }

    pub(crate) fn names_concept(&self, slug: &str) -> bool {
        self.places()
            .any(|place| matches!(place, Scope::Concept(named) if named == slug))
    }

    /// Whether it names the concept `slug` and does not say which one that was.
    pub(crate) fn lacks_uid_of(&self, slug: &str) -> bool {
        self.names_concept(slug) && !self.concept_uids.iter().any(|one| one.slug == slug)
    }

    /// The concepts it names without a uid.
    pub fn concepts_without_uid(&self) -> Vec<&str> {
        let known: HashSet<&str> = self.concept_uids.iter().map(ConceptUid::slug).collect();
        let mut without: Vec<&str> = self
            .places()
            .filter_map(|place| match place {
                Scope::Concept(slug) => Some(slug.as_str()),
                Scope::Path(_) => None,
            })
            .filter(|slug| !known.contains(slug))
            .collect();
        without.sort_unstable();
        without.dedup();
        without
    }

    /// The ticket with each concept under the name it has now. `slug_now` answers for a concept that the map
    /// has under another name than the ticket's. `None` where nothing moved.
    pub fn followed(&self, slug_now: impl Fn(&ConceptUid) -> Option<String>) -> Option<Self> {
        let moved: Vec<(&ConceptUid, Option<String>)> = self
            .concept_uids
            .iter()
            .map(|one| (one, slug_now(one)))
            .collect();
        if moved.iter().all(|(_, now)| now.is_none()) {
            return None;
        }
        // A slug that another concept took since stands in the list twice: the ticket began with the first
        // meaning, and what widened it later has the last.
        let first = |slug: &str| moved.iter().find(|(one, _)| one.slug == slug);
        let last = |slug: &str| moved.iter().rfind(|(one, _)| one.slug == slug);
        let mut followed = self.clone();
        rename(&mut followed.may_change, |slug| first(slug)?.1.clone());
        rename(&mut followed.must_not_change, |slug| first(slug)?.1.clone());
        for more in &mut followed.widened {
            rename(&mut more.may_change, |slug| last(slug)?.1.clone());
        }
        Some(followed)
    }
}

/// Gives each concept of `places` its new name, and leaves one place where two concepts are one by now.
fn rename(places: &mut Vec<Scope>, slug_now: impl Fn(&str) -> Option<String>) {
    let mut stood = HashSet::new();
    places.retain_mut(|place| {
        if let Scope::Concept(slug) = place
            && let Some(now) = slug_now(slug)
        {
            *slug = now;
        }
        stood.insert(place.clone())
    });
}

impl TicketStore {
    /// Writes the uid of a concept that `vault` renamed or merged into the newest tickets of the vault's
    /// repository that name it by a slug of `were` and do not say which concept that was. A vault in no
    /// repository has no tickets. Up to [`crate::NEWEST`] files are read, and those tickets are written.
    pub fn keep_uids_in_tickets_of(vault: &Path, were: &[ConceptUid]) -> Result<(), NotWritten> {
        if were.is_empty() {
            return Ok(());
        }
        match Self::of_until(vault, Instant::now() + GIT_ANSWERS) {
            Ok(store) => store.keep_uids(were),
            Err(NotWritten::NoRepository) => Ok(()),
            Err(why) => Err(why),
        }
    }
}
