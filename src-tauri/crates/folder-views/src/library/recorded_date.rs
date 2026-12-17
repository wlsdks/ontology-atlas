//! The moment a wiki page records under `compiled_at`, read by one rule for the column and the
//! table: ISO 8601 only, and nothing before 2000.

use std::borrow::Cow;

use answer_format::iso_time::parse_iso;

const DAY_MS: i64 = 86_400_000;
const MINUTE_MS: i64 = 60_000;
/// 2000-01-01, the earliest day believed.
const FIRST_DAY: i64 = 10_957;
/// A date this far past the clock still counts as written now.
const CLOCK_SKEW_MS: i64 = 60_000;

/// The time and zone of the computer the list is read on.
#[derive(Clone, Copy)]
pub struct ReaderClock<'a> {
    pub now_ms: i64,
    /// Minutes east of UTC at a moment.
    pub offset_minutes: &'a dyn Fn(i64) -> i64,
}

impl ReaderClock<'_> {
    pub(super) fn has_reached(&self, moment_ms: i64) -> bool {
        moment_ms <= self.now_ms.saturating_add(CLOCK_SKEW_MS)
    }
}

/// `value` as epoch milliseconds. A bare date is that day's midnight where the reader is, and a
/// time that names no zone is the reader's own.
pub fn recorded_instant_ms(value: &str, offset_minutes: &dyn Fn(i64) -> i64) -> Option<i64> {
    let (text, has_zone) = with_plain_zone(value)?;
    let written = parse_iso(&text)?;
    let offset_ms = |moment: i64| offset_minutes(moment) * MINUTE_MS;
    let (instant, day) = if has_zone {
        (written, (written + offset_ms(written)).div_euclid(DAY_MS))
    } else {
        // The offset that holds at the moment itself, not at the same reading in UTC.
        let near = written - offset_ms(written);
        (written - offset_ms(near), written.div_euclid(DAY_MS))
    };
    (day >= FIRST_DAY).then_some(instant)
}

/// The text with its zone as [`parse_iso`] reads one, and whether it names a zone. `None` for what
/// only a script would accept: an hour of 24, or an offset no clock has.
fn with_plain_zone(value: &str) -> Option<(Cow<'_, str>, bool)> {
    let Some((_, time)) = value.split_once('T') else {
        return Some((Cow::Borrowed(value), false));
    };
    if time.starts_with("24") {
        return None;
    }
    if time.ends_with('Z') {
        return Some((Cow::Borrowed(value), true));
    }
    let Some(at) = value.len().checked_sub(time.len()).and_then(|start| {
        let sign = time.rfind(['+', '-'])?;
        Some(start + sign + 1)
    }) else {
        return Some((Cow::Borrowed(value), false));
    };
    let (before, zone) = value.split_at_checked(at)?;
    let (hours, minutes) = match zone.split_once(':') {
        Some(parts) => parts,
        None => zone.split_at_checked(2)?,
    };
    let below = |text: &str, limit: u32| {
        text.len() == 2
            && text.bytes().all(|byte| byte.is_ascii_digit())
            && text.parse::<u32>().is_ok_and(|number| number < limit)
    };
    if !below(hours, 24) || !below(minutes, 60) {
        return None;
    }
    Some((Cow::Owned(format!("{before}{hours}:{minutes}")), true))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nine hours ahead until 2026-06-01, ten after it.
    fn offset(moment_ms: i64) -> i64 {
        let change = parse_iso("2026-05-31T15:00Z").expect("a moment");
        if moment_ms < change { 540 } else { 600 }
    }

    #[test]
    fn a_recorded_time_is_read_where_the_reader_is_unless_it_names_a_zone() {
        let at = |text: &str| parse_iso(text).expect("a moment");
        for (value, instant) in [
            ("2026-01-02", at("2026-01-01T15:00Z")),
            ("2026-01-02T03:04", at("2026-01-01T18:04Z")),
            ("2026-01-02T03:04:05.6789", at("2026-01-01T18:04:05.678Z")),
            ("2026-01-02T03:04:05Z", at("2026-01-02T03:04:05Z")),
            ("2026-01-02T03:04+0530", at("2026-01-01T21:34Z")),
            ("2026-01-02T03:04:05-01:00", at("2026-01-02T04:04:05Z")),
            // The clocks skip that midnight, so it is the moment they change.
            ("2026-06-01", at("2026-05-31T15:00Z")),
            ("2026-06-01T12:00", at("2026-06-01T02:00Z")),
            ("2000-01-01", at("1999-12-31T15:00Z")),
            ("1999-12-31T16:00Z", at("1999-12-31T16:00Z")),
        ] {
            assert_eq!(
                recorded_instant_ms(value, &offset),
                Some(instant),
                "{value}"
            );
        }
    }

    #[test]
    fn what_is_not_an_iso_date_since_2000_is_no_date() {
        for value in [
            "",
            "build 12",
            "2026-02-30",
            "2026-01-02 03:04",
            "2026-01-02T24:00",
            "2026-01-02T03:04:60",
            "2026-01-02T03:04+24:00",
            "2026-01-02T03:04+09:60",
            "2026-01-02T03:04+9",
            "2026-01-02T",
            "1999-12-31",
            "1999-12-31T14:00Z",
        ] {
            assert_eq!(recorded_instant_ms(value, &offset), None, "{value}");
        }
    }
}
