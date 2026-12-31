//! How a place a ticket names is kept. A ticket's form of it is read here alone.

use work_tickets::{ConceptUid, Mention, Scope, Ticket};

/// A place, with the concept its slug meant where the ticket says that. A rename changes the slug and not
/// the uid, so a map of today finds the concept by it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Meant {
    pub scope: Scope,
    pub uid: Option<String>,
}

/// The two ends of the line `ticket` settles. `None` where one of them would be read back as another place,
/// such as `./C:/x`.
pub(crate) fn mended(ticket: &Ticket) -> Option<[Meant; 2]> {
    let mends = ticket.mends.as_ref()?;
    let ends = meant(
        ticket,
        Mention::Mends,
        &[mends.from.clone(), mends.to.clone()],
    );
    let is_same = |place: &Scope| Scope::of(place.text()).as_ref() == Some(place);
    ends.try_into()
        .ok()
        .filter(|ends: &[Meant; 2]| ends.iter().all(|end| is_same(&end.scope)))
}

/// No place has one in it.
const BEFORE_THE_UID: char = '\t';

pub(crate) fn meant(ticket: &Ticket, mention: Mention, places: &[Scope]) -> Vec<Meant> {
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
    let kept = |place: &Meant| {
        let text = place.scope.text();
        let uid = place.uid.as_ref();
        uid.map_or_else(
            || text.to_string(),
            |uid| format!("{text}{BEFORE_THE_UID}{uid}"),
        )
    };
    places.iter().map(kept).collect()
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
