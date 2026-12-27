//! Where a key leads in the panel. Up and down go from row to row, and never onto an answer; Tab goes
//! through all there is; Return never answers.

use super::layout::{Name, Part, Press};
use crate::app_shell::system_calls::macos::panel::Key;

/// What a key can come to.
#[derive(Debug, Clone, Copy)]
pub(super) struct Stop<'a> {
    pub(super) part: &'a Part,
    /// Within a card.
    pub(super) is_inside: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Leads {
    To(Name),
    Presses(Name, Press),
}

pub(super) fn leads(stops: &[Stop<'_>], focus: Option<&Name>, key: Key) -> Option<Leads> {
    let at = stops.iter().position(|stop| Some(&stop.part.name) == focus);
    let to = |at: usize| Some(Leads::To(stops.get(at)?.part.name.clone()));
    let Some(at) = at else {
        let is_move = matches!(key, Key::Tab | Key::BackTab | Key::Down | Key::Up);
        return is_move.then(|| to(0)).flatten();
    };
    let is_row = |at: &usize| stops.get(*at).is_some_and(|stop| !stop.is_inside);
    let part = stops.get(at)?.part;
    let presses = |press: &Press| Some(Leads::Presses(part.name.clone(), press.clone()));
    match key {
        // One past the last is no stop, so nothing moves.
        Key::Tab => to(at + 1),
        Key::BackTab => to(at.saturating_sub(1)),
        Key::Down => to((at + 1..stops.len()).find(is_row)?),
        Key::Up => to((0..at).rev().find(is_row)?),
        Key::Return => {
            let is_answer = |press: &&Press| matches!(press, Press::Answer { .. });
            let press = part.press.as_ref().filter(|press| !is_answer(press));
            presses(part.returns.as_ref().or(press)?)
        }
        Key::Space => presses(part.press.as_ref()?),
        Key::Unfold | Key::Fold => {
            if let Name::Unfolded(group, _) = &part.name {
                let line = Name::Group(*group);
                let is_line = |stop: &Stop<'_>| key == Key::Fold && stop.part.name == line;
                to(stops.iter().position(is_line)?)
            } else if part.unfolds == Some(key == Key::Fold) {
                presses(part.press.as_ref()?)
            } else {
                None
            }
        }
        Key::Escape => None,
    }
}

#[cfg(test)]
#[path = "keys_tests.rs"]
mod tests;
