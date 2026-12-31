//! How a place a ticket names is kept. A ticket's form of it is read here alone.

use work_tickets::Scope;

pub(crate) fn kept_places(places: &[Scope]) -> Vec<String> {
    places
        .iter()
        .map(|place| place.text().to_string())
        .collect()
}

/// `None` where one of them is no place, which only a damaged file holds.
pub(crate) fn places(kept: &[String]) -> Option<Vec<Scope>> {
    kept.iter().map(|text| Scope::of(text)).collect()
}
