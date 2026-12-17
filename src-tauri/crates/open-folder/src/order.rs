use std::cmp::Ordering;

use answer_format::{collation::korean, utf16};

/// The order of every list of the app: Korean collation, then code units where the collator calls
/// two names equal.
pub(crate) fn compare(left: &str, right: &str) -> Ordering {
    korean::compare_text(left, right).then_with(|| utf16::compare(left, right))
}

/// Sorts `items` as [`compare`] does, with one collation key per item.
pub(crate) fn sort_by_name<T>(items: &mut [T], name_of: impl Fn(&T) -> &str) {
    items.sort_by_cached_key(|item| Key::of(name_of(item)));
}

/// Orders as [`compare`] does, for a list sorted once.
#[derive(PartialEq, Eq)]
pub(crate) struct Key {
    collated: Vec<u8>,
    name: Box<str>,
}

impl Key {
    pub fn of(name: &str) -> Self {
        Self {
            collated: korean::sort_key(name),
            name: name.into(),
        }
    }
}

impl Ord for Key {
    fn cmp(&self, other: &Self) -> Ordering {
        self.collated
            .cmp(&other.collated)
            .then_with(|| utf16::compare(&self.name, &other.name))
    }
}

impl PartialOrd for Key {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
