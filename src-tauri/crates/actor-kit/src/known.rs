use std::time::Duration;

use atlas_contract::Why;
use tokio::time::Instant;

/// What may be said of a fact now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Known<T> {
    Yes(T),
    /// The last value there is, and why no newer one came.
    AsOf(T, Why),
    Unknown(Why),
}

impl<T> Known<T> {
    pub fn map<U>(self, change: impl FnOnce(T) -> U) -> Known<U> {
        match self {
            Self::Yes(value) => Known::Yes(change(value)),
            Self::AsOf(value, why) => Known::AsOf(change(value), why),
            Self::Unknown(why) => Known::Unknown(why),
        }
    }
}

/// The last value read, when its reading began, and why the newest reading brought none. Its age is
/// judged when it is asked for, so a source that says nothing at all still turns unknown.
#[derive(Debug, Clone)]
pub(crate) struct Held<T> {
    value: Option<(T, Instant)>,
    missed: Option<Why>,
}

impl<T> Default for Held<T> {
    fn default() -> Self {
        Self {
            value: None,
            missed: None,
        }
    }
}

impl<T: Clone> Held<T> {
    pub(crate) const fn read(value: T, began: Instant) -> Self {
        Self {
            value: Some((value, began)),
            missed: None,
        }
    }

    /// The last value and when its reading began, however long ago.
    pub(crate) fn last(&self) -> Option<(T, Instant)> {
        self.value.clone()
    }

    pub(crate) const fn miss(&mut self, why: Why) {
        self.missed = Some(why);
    }

    pub(crate) fn forget_the_value(&mut self) {
        self.value = None;
    }

    pub(crate) fn is_younger_than(&self, age: Duration, now: Instant) -> bool {
        self.missed.is_none() && self.value_within(age, now).is_some()
    }

    /// `unheard` is why nothing newer was heard by `now`, when that is so.
    pub(crate) fn at(&self, now: Instant, bound: Duration, unheard: Option<Why>) -> Known<T> {
        let missed = unheard.or(self.missed);
        match (self.value_within(bound, now), missed) {
            (Some(value), None) => Known::Yes(value.clone()),
            (Some(value), Some(why)) => Known::AsOf(value.clone(), why),
            (None, missed) => Known::Unknown(missed.unwrap_or(Why::Late)),
        }
    }

    fn value_within(&self, age: Duration, now: Instant) -> Option<&T> {
        let (value, began) = self.value.as_ref()?;
        (now.saturating_duration_since(*began) < age).then_some(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND: Duration = Duration::from_secs(1);
    const BOUND: Duration = Duration::from_secs(10);

    #[test]
    fn a_value_is_known_then_as_of_then_unknown_and_never_empty() {
        let began = Instant::now();
        let mut held = Held::read(7, began);
        assert_eq!(held.at(began + SECOND, BOUND, None), Known::Yes(7));
        assert_eq!(
            held.at(began + BOUND, BOUND, None),
            Known::Unknown(Why::Late)
        );
        held.miss(Why::Refused);
        assert_eq!(
            held.at(began + SECOND, BOUND, None),
            Known::AsOf(7, Why::Refused)
        );
        assert_eq!(
            held.at(began + SECOND, BOUND, Some(Why::Stopped)),
            Known::AsOf(7, Why::Stopped)
        );
        assert_eq!(
            held.at(began + BOUND, BOUND, None),
            Known::Unknown(Why::Refused)
        );
    }
}
