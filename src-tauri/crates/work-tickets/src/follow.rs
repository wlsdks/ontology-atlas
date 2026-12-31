//! How a ticket follows a concept to the name it has now. A ticket names concepts by slug, which a rename,
//! another kind or a merge changes; the `uid:` of the concept, written beside, stays.

use std::collections::HashSet;
use std::fmt;
use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use uuid::Uuid;

use crate::additions::{Addition, Mentions};
use crate::kept_text::moment_text;
use crate::scope::Scope;
use crate::store::{NotWritten, TicketStore};
use crate::ticket::Ticket;
use crate::{NEWEST, TicketNumber};

/// A rename waits no longer for Git to say whose tickets they are.
const GIT_ANSWERS: Duration = Duration::from_millis(2500);
/// Between two tickets the lock is free for longer than another program waits before it asks again.
const FREE_FOR_OTHERS: Duration = Duration::from_millis(20);

/// A slug and the uid of the concept it leads to.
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

/// Where a ticket names a concept. The same slug may mean another one in each.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mention {
    /// In `may_change` or `must_not_change`.
    Plan,
    /// In what the scope was widened with at that time.
    Widened(Moment),
    /// In `mends`.
    Mends,
}

/// What a uid of [`Mention::Mends`] has behind it.
const IN_MENDS: &str = "mends";

/// Which concept one mention of a slug meant: `capabilities/cart 01890f3e-…`, with the time of the
/// widening behind it where that named it, or `mends`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MentionedUid {
    pub concept: ConceptUid,
    pub mention: Mention,
}

impl MentionedUid {
    /// A slug may have a space in it, and nothing behind it has one.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let (before, last) = text.trim_end().rsplit_once(' ')?;
        let (slug, uid, mention) = if is_canonical(last) {
            (before, last, Mention::Plan)
        } else {
            let (slug, uid) = before.trim_end().rsplit_once(' ')?;
            let mention = match last {
                IN_MENDS => Mention::Mends,
                time => Mention::Widened(Moment::parse(time)?),
            };
            (slug, uid, mention)
        };
        is_canonical(uid).then(|| Self {
            concept: ConceptUid {
                slug: slug.trim_end().to_string(),
                uid: uid.to_string(),
            },
            mention,
        })
    }
}

impl fmt::Display for MentionedUid {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let ConceptUid { slug, uid } = &self.concept;
        write!(formatter, "{slug} {uid}")?;
        match self.mention {
            Mention::Plan => Ok(()),
            Mention::Widened(at) => write!(formatter, " {}", moment_text(at)),
            Mention::Mends => write!(formatter, " {IN_MENDS}"),
        }
    }
}

/// What a map says of a concept a ticket names, asked by its uid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OnMap {
    /// The slug leads to it, or the map does not tell which one it is.
    AsWritten,
    /// It has this slug now.
    Under(String),
    /// The map does not have it, and by its slug has another one.
    Lost,
}

fn is_concept(place: &Scope, slug: &str) -> bool {
    matches!(place, Scope::Concept(named) if named == slug)
}

fn names_concept(places: &[Scope], slug: &str) -> bool {
    places.iter().any(|place| is_concept(place, slug))
}

impl Ticket {
    /// The mentions of `slug`. Two widenings of one time cannot be told apart, so they are none.
    fn mentions(&self, slug: &str) -> Vec<Mention> {
        let is_in_the_plan =
            names_concept(&self.may_change, slug) || names_concept(&self.must_not_change, slug);
        let mut mentions = Vec::from_iter(is_in_the_plan.then_some(Mention::Plan));
        let mends = self.mends.as_ref();
        if mends.is_some_and(|it| is_concept(&it.from, slug) || is_concept(&it.to, slug)) {
            mentions.push(Mention::Mends);
        }
        let widened = self.widened.iter();
        let widened: Vec<Moment> = widened
            .filter(|more| names_concept(&more.may_change, slug))
            .map(|more| more.at)
            .collect();
        let once = |at: &&Moment| widened.iter().filter(|other| other == at).count() == 1;
        mentions.extend(widened.iter().filter(once).copied().map(Mention::Widened));
        mentions
    }

    pub(crate) fn names(&self, told: &MentionedUid) -> bool {
        self.mentions(&told.concept.slug).contains(&told.mention)
    }

    fn has_uid(&self, slug: &str, mention: Mention) -> bool {
        let mut told = self.concept_uids.iter();
        told.any(|one| one.mention == mention && one.concept.slug == slug)
    }

    /// Whether it names the concept `slug` somewhere and does not say which one that was.
    fn lacks_uid_of(&self, slug: &str) -> bool {
        let mentions = self.mentions(slug);
        mentions.iter().any(|mention| !self.has_uid(slug, *mention))
    }

    /// What `uids` say of it that it does not say itself.
    pub(crate) fn uids_to_learn(&self, uids: &[ConceptUid], of: Mentions) -> Vec<MentionedUid> {
        let told = uids.iter().flat_map(|concept| {
            let mentions = self.mentions(&concept.slug).into_iter();
            let mentions = mentions.filter(move |mention| match of {
                Mentions::Just(just) => *mention == just,
                Mentions::WithoutUid => !self.has_uid(&concept.slug, *mention),
            });
            mentions.map(|mention| MentionedUid {
                concept: concept.clone(),
                mention,
            })
        });
        told.filter(|one| !self.concept_uids.contains(one))
            .collect()
    }

    /// Takes in `uids` as its file does with [`Addition::ConceptUids`]; `false` where it knows them.
    pub fn learn_uids(&mut self, uids: &[ConceptUid], of: Mentions) -> bool {
        let new = self.uids_to_learn(uids, of);
        let has_new = !new.is_empty();
        self.concept_uids.extend(new);
        has_new
    }

    /// Which concept `mention` meant by `slug`, where the ticket says so. Named twice with another meaning,
    /// it tells neither.
    pub fn meant(&self, mention: Mention, slug: &str) -> Option<&ConceptUid> {
        let of_it = |one: &&MentionedUid| one.mention == mention && one.concept.slug == slug;
        let mut told = self.concept_uids.iter().filter(of_it);
        let first = told.next()?;
        told.all(|other| other == first).then_some(&first.concept)
    }

    /// The ticket with each concept as the map has it now. `None` where all stay as they are written.
    pub fn followed(&self, on_map: impl Fn(&ConceptUid) -> OnMap) -> Option<Self> {
        let mut told = self.concept_uids.iter();
        if told.all(|one| on_map(&one.concept) == OnMap::AsWritten) {
            return None;
        }
        let now = |mention: Mention, slug: &str| self.meant(mention, slug).map(&on_map);
        let mut followed = self.clone();
        follow(&mut followed.may_change, |slug| now(Mention::Plan, slug));
        follow(&mut followed.must_not_change, |slug| {
            now(Mention::Plan, slug)
        });
        if let Some(mends) = &mut followed.mends {
            for place in [&mut mends.from, &mut mends.to] {
                stand_as_now(place, |slug| now(Mention::Mends, slug));
            }
        }
        for more in &mut followed.widened {
            let mention = Mention::Widened(more.at);
            follow(&mut more.may_change, |slug| now(mention, slug));
        }
        Some(followed)
    }
}

fn stand_as_now(place: &mut Scope, now: impl Fn(&str) -> Option<OnMap>) {
    if let Scope::Concept(slug) = place {
        match now(slug) {
            None | Some(OnMap::AsWritten) => {}
            Some(OnMap::Under(now)) => *slug = now,
            Some(OnMap::Lost) => *place = Scope::LostConcept(std::mem::take(slug)),
        }
    }
}

/// Puts each concept of `places` as it is now, and leaves one place where two concepts are one by now.
fn follow(places: &mut Vec<Scope>, now: impl Fn(&str) -> Option<OnMap>) {
    let mut stood = HashSet::new();
    places.retain_mut(|place| {
        stand_as_now(place, &now);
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
        // A folder can say of itself that it belongs to a repository that knows nothing of it.
        store.place_of(vault)?;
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
    /// Writes the uids into those tickets, about 30 ms for each with the time that is left to others. One
    /// that cannot be written keeps none of the others back; the answer is the first refusal.
    pub fn keep(self) -> Result<(), NotWritten> {
        let Some(store) = self.store else {
            return Ok(());
        };
        let more = [Addition::ConceptUids {
            uids: self.were,
            of: Mentions::WithoutUid,
        }];
        let mut refused = None;
        let mut has_written = false;
        for number in self.numbers {
            // A turn for each, so that an agent with a ticket to write comes in between.
            if has_written {
                std::thread::sleep(FREE_FOR_OTHERS);
            }
            has_written = true;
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
