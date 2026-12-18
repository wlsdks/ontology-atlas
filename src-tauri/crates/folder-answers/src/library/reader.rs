//! The person reading: the moment, the zone and the language, as the page tells them. This crate asks
//! the computer for none of them, so an answer is the same in the app and in a test.

use answer_format::collation;
use answer_format::iso_time::{parse_iso, to_iso_string};
use folder_views::{NameOrder, recorded_instant_ms};
use serde::Deserialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

const DAY_MS: i64 = 86_400_000;
const MINUTE_MS: i64 = 60_000;

/// When, where and in which language the Library is read.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LibraryReader {
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub now_ms: i64,
    /// The zone's offsets, the oldest first; each holds from its moment on, and the first holds
    /// before it too.
    pub zone: Vec<ZoneOffset>,
    /// The screen's language, which names are ordered in.
    pub language: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ZoneOffset {
    #[cfg_attr(feature = "typescript", ts(type = "number"))]
    pub from_ms: i64,
    /// Minutes east of UTC.
    pub minutes: i32,
}

impl LibraryReader {
    /// The order of names the screen's own collator gives.
    pub(super) fn names(&self) -> NameOrder {
        match self.language.split('-').next() {
            Some("ko") => {
                NameOrder::new(collation::korean::compare_text, collation::korean::sort_key)
            }
            Some("ja") => NameOrder::new(
                collation::japanese::compare_text,
                collation::japanese::sort_key,
            ),
            Some("zh") => NameOrder::new(
                collation::chinese::compare_text,
                collation::chinese::sort_key,
            ),
            _ => NameOrder::new(collation::compare_text, collation::sort_key),
        }
    }

    pub(super) fn offset_minutes(&self, moment_ms: i64) -> i64 {
        let reached = self
            .zone
            .partition_point(|offset| offset.from_ms <= moment_ms);
        self.zone
            .get(reached.saturating_sub(1))
            .map_or(0, |offset| i64::from(offset.minutes))
    }

    /// The reader's day number of a moment: days since 1970-01-01.
    pub(super) fn day_of(&self, moment_ms: i64) -> i32 {
        day_number(moment_ms + self.offset_minutes(moment_ms) * MINUTE_MS)
    }

    pub(super) fn today(&self) -> i32 {
        self.day_of(self.now_ms)
    }

    /// The day a page's `compiled_at` falls on, `None` for what is no believable date.
    pub(super) fn recorded_day(&self, value: &str) -> Option<i32> {
        let offset = |moment| self.offset_minutes(moment);
        recorded_instant_ms(value, &offset).map(|moment| self.day_of(moment))
    }
}

fn day_number(ms: i64) -> i32 {
    i32::try_from(ms.div_euclid(DAY_MS)).unwrap_or(i32::MAX)
}

/// `YYYY-MM-DD`.
pub(super) fn iso_day(day: i32) -> String {
    let mut text = to_iso_string(i64::from(day) * DAY_MS);
    text.truncate(text.find('T').unwrap_or(text.len()));
    text
}

/// Months since January 1970 of a day.
pub(super) fn month_of(day: i32) -> i32 {
    let text = iso_day(day);
    let mut parts = text.split('-').map(str::parse::<i32>);
    match (parts.next(), parts.next()) {
        (Some(Ok(year)), Some(Ok(month))) => (year - 1970) * 12 + month - 1,
        _ => 0,
    }
}

/// The first day of a month counted by [`month_of`].
pub(super) fn first_day_of(month: i32) -> i32 {
    let year = 1970 + month.div_euclid(12);
    let text = format!("{year:04}-{:02}-01", month.rem_euclid(12) + 1);
    parse_iso(&text).map_or(0, day_number)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reader(zone: &[(i64, i32)]) -> LibraryReader {
        LibraryReader {
            now_ms: 0,
            language: "en".to_string(),
            zone: zone
                .iter()
                .map(|&(from_ms, minutes)| ZoneOffset { from_ms, minutes })
                .collect(),
        }
    }

    #[test]
    fn a_day_is_the_readers_under_the_offset_that_held_at_the_moment() {
        let change = parse_iso("2026-03-29T01:00Z").unwrap();
        let reader = reader(&[(0, 0), (change, 60)]);
        let day = |text: &str| iso_day(reader.day_of(parse_iso(text).unwrap()));
        assert_eq!(day("2026-01-10T23:30Z"), "2026-01-10");
        assert_eq!(day("2026-07-10T23:30Z"), "2026-07-11");
        let recorded = |text: &str| reader.recorded_day(text).map(iso_day);
        assert_eq!(recorded("2026-07-10").as_deref(), Some("2026-07-10"));
        assert_eq!(recorded("soon"), None);
    }

    #[test]
    fn a_month_counts_from_1970_and_starts_on_its_first_day() {
        let day = |text: &str| day_number(parse_iso(text).unwrap());
        assert_eq!(month_of(day("2026-02-28")), 56 * 12 + 1);
        assert_eq!(first_day_of(56 * 12 + 1), day("2026-02-01"));
    }
}
