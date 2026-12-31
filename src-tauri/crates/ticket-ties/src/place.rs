//! How a place a ticket names is kept. A ticket's form of it is read here alone.

use work_tickets::Scope;

pub(crate) fn kept_places(places: &[Scope]) -> Vec<String> {
    places
        .iter()
        .map(|place| place.text().to_string())
        .collect()
}

/// Text such as `./C:/x` names one place as it is read and another, or none, once it was kept.
pub(crate) fn can_be_kept(place: &Scope) -> bool {
    Scope::of(place.text()).as_ref() == Some(place)
}

/// `None` where one of them is no place, which only a damaged file holds.
pub(crate) fn places(kept: &[String]) -> Option<Vec<Scope>> {
    kept.iter().map(|text| Scope::of(text)).collect()
}
