//! Which tickets may change the same places. It warns and locks nothing.

use crate::scope::{Scope, shared_places};
use crate::state::{AgentNow, GitSays, TicketState, state};
use crate::ticket::Ticket;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharesPlaces<'a> {
    pub ticket: &'a Ticket,
    /// The narrower of the two names of each place.
    pub places: Vec<String>,
}

/// Those of `others` whose work main does not have yet, closed or not, and that name a place `ticket` names
/// too, in their order. `paths_of` tells the files and folders of a concept by its slug, as the map has
/// them; without a map none. `says` answers for all of `others`, and is asked only where one may be open.
pub fn may_change_the_same<'a>(
    ticket: &Ticket,
    others: &[&'a Ticket],
    paths_of: impl Fn(&str) -> Vec<Scope>,
    says: impl FnOnce(&[&'a Ticket]) -> Vec<GitSays>,
) -> Vec<SharesPlaces<'a>> {
    let may_be_open = |other: &Ticket| {
        other.number != ticket.number && other.is_taken() && other.landed.is_none()
    };
    if !others.iter().any(|other| may_be_open(other)) {
        return Vec::new();
    }
    let mine = ticket.scope();
    let told = says(others).into_iter().zip(others);
    let open = told.filter(|(git, other)| {
        let stands = state(other, *git, AgentNow::NotKnown);
        may_be_open(other) && !matches!(stands, TicketState::Merged | TicketState::Gone)
    });
    open.filter_map(|(_, other)| {
        let places = named_by_both(&mine, &other.scope(), &paths_of);
        (!places.is_empty()).then_some(SharesPlaces {
            ticket: other,
            places,
        })
    })
    .collect()
}

/// A concept both name stands for its files; one that only one names meets the other's by them.
fn named_by_both(
    mine: &[Scope],
    theirs: &[Scope],
    paths_of: &impl Fn(&str) -> Vec<Scope>,
) -> Vec<String> {
    let mut shared = shared_places(mine, theirs);
    let is_concept = |scope: &Scope| matches!(scope, Scope::Concept(_));
    if !mine.iter().chain(theirs).any(is_concept) {
        return shared;
    }
    let reach = |scopes: &[Scope]| -> Vec<Scope> {
        let paths = scopes.iter().flat_map(|scope| match scope {
            Scope::Path(_) => vec![scope.clone()],
            Scope::LostConcept(_) => Vec::new(),
            Scope::Concept(slug) if shared.contains(slug) => Vec::new(),
            Scope::Concept(slug) => paths_of(slug),
        });
        paths.collect()
    };
    for place in shared_places(&reach(mine), &reach(theirs)) {
        if !shared.contains(&place) {
            shared.push(place);
        }
    }
    shared
}
