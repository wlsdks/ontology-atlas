//! What has begun and has no end yet, found by any of its names at once however much of it a file holds.

use std::collections::{HashMap, VecDeque};

#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Name {
    Call(String),
    /// Codex names a command of a script anew, so that only its words tell which one it is.
    Command(String),
}

impl Name {
    pub(super) fn of_a_command(command: &str) -> Self {
        Self::Command(command.trim().to_owned())
    }
}

pub(super) struct Unended<T> {
    held: Vec<Option<T>>,
    places: HashMap<Name, VecDeque<usize>>,
}

impl<T> Unended<T> {
    pub(super) fn new() -> Self {
        Self {
            held: Vec::new(),
            places: HashMap::new(),
        }
    }

    pub(super) fn hold(&mut self, names: Vec<Name>, one: T) {
        for name in names {
            let places = self.places.entry(name).or_default();
            places.push_back(self.held.len());
        }
        self.held.push(Some(one));
    }

    /// The one of that name that began first.
    pub(super) fn take(&mut self, name: &Name) -> Option<T> {
        let places = self.places.get_mut(name)?;
        while let Some(place) = places.pop_front() {
            // It may be taken by another name.
            if let Some(one) = self.held.get_mut(place).and_then(Option::take) {
                return Some(one);
            }
        }
        None
    }

    pub(super) fn take_all(&mut self) -> impl Iterator<Item = T> + use<T> {
        std::mem::replace(self, Self::new())
            .held
            .into_iter()
            .flatten()
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;

    #[test]
    fn many_without_an_end_are_each_found_at_once() {
        let mut unended = Unended::new();
        let call = |number: usize| Name::Call(format!("c{number}"));
        for number in 0..60_000 {
            unended.hold(vec![call(number), Name::of_a_command("ls")], number);
        }
        let began = Instant::now();
        for number in (1..60_000).rev() {
            assert_eq!(unended.take(&call(number)), Some(number));
        }
        assert_eq!(unended.take(&Name::of_a_command(" ls\n")), Some(0));
        assert_eq!(unended.take(&Name::of_a_command("ls")), None);
        assert!(began.elapsed() < Duration::from_secs(3));
    }
}
