//! A test's day: the builders take only a checked [`Day`].

use organization_documents::Day;

pub fn day(text: &str) -> Day {
    Day::parse(text).expect("a calendar day written YYYY-MM-DD")
}
