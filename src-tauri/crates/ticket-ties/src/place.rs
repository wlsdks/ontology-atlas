//! How a place a ticket names is kept. A ticket's form of it is read here alone.

use work_tickets::{ConceptUid, Mention, Scope, Ticket};

/// A place, with the concept its slug meant where the ticket says that. A rename changes the slug and not
/// the uid, so a map of today finds the concept by it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Meant {
    pub scope: Scope,
    pub uid: Option<String>,
}

/// The two ends of the line `ticket` settles. `None` where one of them would be read back as another place.
pub(crate) fn mended(ticket: &Ticket) -> Option<[Meant; 2]> {
    let mends = ticket.mends.as_ref()?;
    let ends = [mends.from.clone(), mends.to.clone()];
    kept_as_read(ticket, Mention::Mends, &ends).try_into().ok()
}

const BEFORE_THE_UID: char = '\t';

fn meant(ticket: &Ticket, mention: Mention, places: &[Scope]) -> Vec<Meant> {
    let one = |scope: &Scope| Meant {
        uid: match scope {
            Scope::Concept(slug) => ticket.meant(mention, slug).map(|it| it.uid().to_string()),
            Scope::LostConcept(_) | Scope::Path(_) => None,
        },
        scope: scope.clone(),
    };
    places.iter().map(one).collect()
}

pub(crate) fn kept_places(places: &[Meant]) -> Vec<String> {
    places.iter().map(kept).collect()
}

fn kept(place: &Meant) -> String {
    let text = place.scope.text();
    let uid = place.uid.as_ref();
    uid.map_or_else(
        || text.to_string(),
        |uid| format!("{text}{BEFORE_THE_UID}{uid}"),
    )
}

/// Each of `places` that reads back from the kept file as it is now. Text such as `./C:/x` would name another
/// place then, or none, and spoil the file for all.
pub(crate) fn kept_as_read(ticket: &Ticket, mention: Mention, places: &[Scope]) -> Vec<Meant> {
    let mut meant = meant(ticket, mention, places);
    meant.retain(|one| place(&kept(one)).as_ref() == Some(one));
    meant
}

/// Each place `ticket` was first meant for, or none where one of them cannot be kept or read.
pub(crate) fn whole_scope(ticket: &Ticket) -> Vec<Meant> {
    let scope = kept_as_read(ticket, Mention::Plan, &ticket.may_change);
    let is_whole = !ticket.has_unread_place && scope.len() == ticket.may_change.len();
    if is_whole { scope } else { Vec::new() }
}

/// `None` where one of them is no place, which only a damaged file holds.
pub(crate) fn places(kept: &[String]) -> Option<Vec<Meant>> {
    kept.iter().map(|text| place(text)).collect()
}

fn place(kept: &str) -> Option<Meant> {
    let Some((slug, uid)) = kept.split_once(BEFORE_THE_UID) else {
        let scope = Scope::of(kept)?;
        return Some(Meant { scope, uid: None });
    };
    let concept = ConceptUid::of(slug, uid)?;
    Some(Meant {
        scope: Scope::Concept(concept.slug().to_string()),
        uid: Some(concept.uid().to_string()),
    })
}
