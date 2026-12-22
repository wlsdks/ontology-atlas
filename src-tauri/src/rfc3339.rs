//! RFC 3339 timestamps, parsed and printed exactly as the app's stored and sent text has
//! always read: the same inputs accepted, the same bytes written. `time` does the calendar
//! arithmetic; the text is handled here because its own RFC 3339 printer trims fraction digits
//! and writes `Z` where the app writes `+00:00`.
//!
//! A leap second (`:60`) is accepted, as RFC 3339 allows, and kept as one more second of
//! nanoseconds on `:59`, so it prints back as `:60`.

use std::cmp::Ordering;
use std::fmt::Write as _;
use std::str::FromStr;
use time::{Date, Month, OffsetDateTime, PrimitiveDateTime, Time, UtcOffset};

/// One instant with the offset it was written in.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Timestamp {
    /// The wall-clock fields in `offset`, seconds at most 59.
    local: PrimitiveDateTime,
    /// Nanoseconds past `local`'s second: up to 1,999,999,999 for a leap second.
    nanosecond: u32,
    offset: UtcOffset,
}

const NANOS_PER_SECOND: u32 = 1_000_000_000;

impl Timestamp {
    /// Parses RFC 3339 `date-time`: `T`, `t` or a space between date and time, any number of
    /// fraction digits (the tenth on are ignored), and `Z`, `z` or `±hh:mm` (hours at most 23)
    /// as the offset. Anything else, including trailing text, is `None`.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let bytes = text.as_bytes();
        let digit = |index: usize| -> Option<u8> {
            bytes
                .get(index)
                .filter(|byte| byte.is_ascii_digit())
                .map(|byte| byte - b'0')
        };
        let two = |index: usize| -> Option<u8> { Some(digit(index)? * 10 + digit(index + 1)?) };
        let at = |index: usize, wanted: &[u8]| bytes.get(index).is_some_and(|b| wanted.contains(b));
        if bytes.len() < 19 {
            return None;
        }
        let year = i32::from(two(0)?) * 100 + i32::from(two(2)?);
        if !at(4, b"-") || !at(7, b"-") || !at(10, b"tT ") || !at(13, b":") || !at(16, b":") {
            return None;
        }
        let date = Date::from_calendar_date(year, Month::try_from(two(5)?).ok()?, two(8)?).ok()?;
        let (hour, minute, second) = (two(11)?, two(14)?, two(17)?);
        if hour > 23 || minute > 59 || second > 60 {
            return None;
        }
        let (second, mut nanosecond) = if second == 60 {
            (59, NANOS_PER_SECOND)
        } else {
            (second, 0)
        };
        let mut rest = text.get(19..)?;
        if let Some(fraction) = rest.strip_prefix('.') {
            let digits = fraction.bytes().take_while(u8::is_ascii_digit).count();
            if digits == 0 {
                return None;
            }
            let mut place = NANOS_PER_SECOND;
            for byte in fraction.bytes().take(digits.min(9)) {
                place /= 10;
                nanosecond += u32::from(byte - b'0') * place;
            }
            rest = fraction.get(digits..)?;
        }
        let offset = parse_offset(rest)?;
        let local = PrimitiveDateTime::new(date, Time::from_hms(hour, minute, second).ok()?);
        Some(Self {
            local,
            nanosecond,
            offset,
        })
    }

    /// The instant `seconds` after the Unix epoch, in UTC.
    pub(crate) fn from_unix_seconds(seconds: i64) -> Option<Self> {
        let utc = OffsetDateTime::from_unix_timestamp(seconds).ok()?;
        Some(Self::of_utc(utc))
    }

    /// Now, in UTC, to the nanosecond the system clock gives.
    pub(crate) fn now() -> Self {
        Self::of_utc(OffsetDateTime::now_utc())
    }

    fn of_utc(utc: OffsetDateTime) -> Self {
        Self {
            local: PrimitiveDateTime::new(
                utc.date(),
                Time::from_hms(utc.hour(), utc.minute(), utc.second()).unwrap_or(Time::MIDNIGHT),
            ),
            nanosecond: utc.nanosecond(),
            offset: UtcOffset::UTC,
        }
    }

    /// Whole seconds since the Unix epoch; a leap second counts as its `:59`.
    pub(crate) fn unix_seconds(&self) -> i64 {
        self.local.assume_offset(self.offset).unix_timestamp()
    }

    /// Milliseconds since the Unix epoch; a leap second's milliseconds run on past 999. Only the
    /// confined pull-request cache, which exists on Unix alone, orders by it.
    #[cfg(any(unix, test))]
    pub(crate) fn unix_milliseconds(&self) -> i64 {
        self.unix_seconds() * 1000 + i64::from(self.nanosecond / 1_000_000)
    }

    /// `2026-11-29T03:04:05.678Z`: milliseconds always, `Z` for a zero offset and `±hh:mm`
    /// otherwise.
    pub(crate) fn to_millis_text(self) -> String {
        let mut text = self.date_and_time_text();
        let _ = write!(
            text,
            ".{:03}",
            (self.nanosecond % NANOS_PER_SECOND) / 1_000_000
        );
        self.push_offset(&mut text, true);
        text
    }

    /// `2026-11-29T03:04:05.678+00:00`: no fraction for a whole second, otherwise 3, 6 or 9
    /// digits, whichever is the fewest that hold it exactly; the offset always as `±hh:mm`.
    pub(crate) fn to_text(self) -> String {
        let mut text = self.date_and_time_text();
        let fraction = self.nanosecond % NANOS_PER_SECOND;
        if fraction == 0 {
        } else if fraction.is_multiple_of(1_000_000) {
            let _ = write!(text, ".{:03}", fraction / 1_000_000);
        } else if fraction.is_multiple_of(1_000) {
            let _ = write!(text, ".{:06}", fraction / 1_000);
        } else {
            let _ = write!(text, ".{fraction:09}");
        }
        self.push_offset(&mut text, false);
        text
    }

    fn date_and_time_text(&self) -> String {
        let (date, time) = (self.local.date(), self.local.time());
        let second = time.second() + u8::from(self.nanosecond >= NANOS_PER_SECOND);
        let mut text = String::with_capacity(32);
        let year = date.year();
        if (0..=9999).contains(&year) {
            let _ = write!(text, "{year:04}");
        } else {
            let _ = write!(text, "{year:+05}");
        }
        let _ = write!(
            text,
            "-{:02}-{:02}T{:02}:{:02}:{:02}",
            u8::from(date.month()),
            date.day(),
            time.hour(),
            time.minute(),
            second
        );
        text
    }

    fn push_offset(&self, text: &mut String, zulu: bool) {
        let seconds = self.offset.whole_seconds();
        if seconds == 0 && zulu {
            text.push('Z');
            return;
        }
        let sign = if seconds < 0 { '-' } else { '+' };
        let minutes = seconds.unsigned_abs() / 60;
        let _ = write!(text, "{sign}{:02}:{:02}", minutes / 60, minutes % 60);
    }

    fn instant(&self) -> (i64, u32) {
        (self.unix_seconds(), self.nanosecond)
    }
}

fn parse_offset(text: &str) -> Option<UtcOffset> {
    if text == "Z" || text == "z" {
        return Some(UtcOffset::UTC);
    }
    let (negative, rest) = if let Some(rest) = text.strip_prefix('+') {
        (false, rest)
    } else if let Some(rest) = text.strip_prefix('-') {
        (true, rest)
    } else {
        // U+2212 MINUS SIGN, which RFC 3339 readers commonly accept for `-`.
        (true, text.strip_prefix('\u{2212}')?)
    };
    let bytes = rest.as_bytes();
    if bytes.len() != 5 || bytes.get(2) != Some(&b':') {
        return None;
    }
    let number = |range: std::ops::Range<usize>| -> Option<i32> {
        let part = rest.get(range)?;
        part.bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| part.parse().ok())
            .flatten()
    };
    let (hours, minutes) = (number(0..2)?, number(3..5)?);
    if hours > 23 || minutes > 59 {
        return None;
    }
    let seconds = (hours * 60 + minutes) * 60;
    UtcOffset::from_whole_seconds(if negative { -seconds } else { seconds }).ok()
}

/// Two timestamps compare by the instant they name, whatever offsets they were written in.
impl PartialEq for Timestamp {
    fn eq(&self, other: &Self) -> bool {
        self.instant() == other.instant()
    }
}

impl Eq for Timestamp {}

impl PartialOrd for Timestamp {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Timestamp {
    fn cmp(&self, other: &Self) -> Ordering {
        self.instant().cmp(&other.instant())
    }
}

/// Whether `text` is an RFC 3339 timestamp `Timestamp::parse` accepts.
pub(crate) fn is_rfc3339(text: &str) -> bool {
    Timestamp::parse(text).is_some()
}

/// Now as `2026-11-29T03:04:05.678Z`.
pub(crate) fn now_millis_text() -> String {
    Timestamp::now().to_millis_text()
}

/// Now as `2026-11-29T03:04:05.678901234+00:00` (see `Timestamp::to_text`).
pub(crate) fn now_text() -> String {
    Timestamp::now().to_text()
}

/// Seconds since the Unix epoch, now.
pub(crate) fn now_unix_seconds() -> i64 {
    OffsetDateTime::now_utc().unix_timestamp()
}

/// The UTC time `ctime(3)` prints, `Sun Nov  1 09:47:42 2026`, as Unix seconds. Runs of spaces
/// count as one; weekday and month are three-letter names in any case, and the weekday must be
/// the date's.
pub(crate) fn parse_ctime_utc(text: &str) -> Option<i64> {
    let mut parts = text.split_whitespace();
    let (weekday, month, day, clock, year) = (
        parts.next()?,
        parts.next()?,
        parts.next()?,
        parts.next()?,
        parts.next()?,
    );
    if parts.next().is_some() {
        return None;
    }
    let mut clock = clock.split(':');
    let (hour, minute, second): (u8, u8, u8) = (
        short_number(clock.next()?, 2)?,
        short_number(clock.next()?, 2)?,
        short_number(clock.next()?, 2)?,
    );
    if clock.next().is_some() || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let month = (1..)
        .zip(MONTHS)
        .find(|(_, name)| names_match(month, name))
        .and_then(|(number, _)| Month::try_from(number).ok())?;
    let date =
        Date::from_calendar_date(short_number(year, 4)?, month, short_number(day, 2)?).ok()?;
    let weekday = WEEKDAYS
        .iter()
        .position(|name| names_match(weekday, name))?;
    if usize::from(date.weekday().number_days_from_monday()) != weekday {
        return None;
    }
    let time = Time::from_hms(hour, minute, second.min(59)).ok()?;
    Some(
        PrimitiveDateTime::new(date, time)
            .assume_utc()
            .unix_timestamp(),
    )
}

/// `text` as a number, when it is one to `most` digits and nothing else.
fn short_number<T: FromStr>(text: &str, most: usize) -> Option<T> {
    (text.len() <= most && text.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

const WEEKDAYS: [&str; 7] = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
];
const MONTHS: [&str; 12] = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

/// `text` is the first three letters of `name`, in any case.
fn names_match(text: &str, name: &str) -> bool {
    text.len() == 3
        && name
            .get(..3)
            .is_some_and(|short| short.eq_ignore_ascii_case(text))
}

#[cfg(test)]
#[path = "rfc3339_tests.rs"]
mod tests;
