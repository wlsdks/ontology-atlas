//! How a ticket follows a concept to the name it has now. A ticket names concepts by slug, which a rename,
//! another kind or a merge changes; the `uid:` of the concept, written beside, stays.

use std::collections::HashSet;
use std::fmt;
use std::path::Path;
use std::time::{Duration, Instant};

use uuid::Uuid;

use crate::additions::{Addition, Named};
use crate::scope::Scope;
use crate::store::{NotWritten, TicketStore};
use crate::ticket::Ticket;
use crate::{NEWEST, TicketNumber};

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
        is_canonical(uid).then(|| Self {
            slug,
            uid: uid.to_string(),
        })
    }

    /// A slug may have a space in it, and a uid has none.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let (slug, uid) = text.rsplit_once(' ')?;
        let slug = slug.trim_end();
        is_canonical(uid).then(|| Self {
            slug: slug.to_string(),
            uid: uid.to_string(),
        })
    }

    pub fn slug(&self) -> &str {
        &self.slug
    }

    pub fn uid(&self) -> &str {
        &self.uid
    }
}

fn is_canonical(uid: &str) -> bool {
    let mut written = Uuid::encode_buffer();
    Uuid::try_parse(uid).is_ok_and(|read| read.hyphenated().encode_lower(&mut written) == uid)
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
    fn lacks_uid_of(&self, slug: &str) -> bool {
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

/// The newest tickets of a repository, up to [`NEWEST`], none read yet. A vault in no repository has none.
#[derive(Debug, Default)]
pub struct NewestTickets {
    store: Option<TicketStore>,
    numbers: Vec<TicketNumber>,
}

impl NewestTickets {
    pub fn beside(vault: &Path) -> Result<Self, NotWritten> {
        let store = match TicketStore::of_until(vault, Instant::now() + GIT_ANSWERS) {
            Ok(store) => store,
            Err(NotWritten::NoRepository) => return Ok(Self::default()),
            Err(why) => return Err(why),
        };
        let mut numbers = store.numbers()?;
        numbers.truncate(NEWEST);
        Ok(Self {
            store: Some(store),
            numbers,
        })
    }

    /// Those that name one of `were`, a concept that is renamed or merged by each slug it had, and do not
    /// say which concept that was. Nothing is written, so this can go on while the map is changed.
    pub fn without_uids(self, were: Vec<ConceptUid>) -> WithoutUids {
        let mut numbers = self.numbers;
        if let Some(store) = &self.store {
            numbers.retain(|number| {
                // One that cannot be read is no reason to leave the others as they are.
                let ticket = store.read_naming(*number, &were).ok().flatten();
                let lacks_one =
                    |ticket: Ticket| were.iter().any(|one| ticket.lacks_uid_of(&one.slug));
                ticket.is_some_and(lacks_one)
            });
        }
        WithoutUids {
            were,
            store: self.store,
            numbers,
        }
    }
}

/// The tickets of a repository that name a concept by a slug it had and do not say which one that was.
#[derive(Debug)]
pub struct WithoutUids {
    were: Vec<ConceptUid>,
    store: Option<TicketStore>,
    numbers: Vec<TicketNumber>,
}

impl WithoutUids {
    /// Writes the uids into those tickets, about 8 ms each. One that cannot be written keeps none of the others back; the
    /// answer is the first refusal.
    pub fn keep(self) -> Result<(), NotWritten> {
        let Some(store) = self.store else {
            return Ok(());
        };
        let more = [Addition::ConceptUids {
            uids: self.were,
            named: Named::Before,
        }];
        let mut refused = None;
        for number in self.numbers {
            // A turn for each, so that an agent with a ticket to write comes in between.
            match store.add(number, &more) {
                Ok(_) | Err(NotWritten::NoSuchTicket) => {}
                // Each of the others would wait as long.
                Err(NotWritten::Busy) => return Err(NotWritten::Busy),
                Err(why) => refused = refused.or(Some(why)),
            }
        }
        refused.map_or(Ok(()), Err)
    }
}
