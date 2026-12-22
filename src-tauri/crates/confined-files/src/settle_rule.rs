//! When a stamp can be trusted: the one rule every cache of a file's contents asks.
//!
//! A file written again inside the clock's grain keeps its stamp, so a later stamp that equals the
//! one a cache holds proves nothing unless the file was already old when that stamp was taken.
//! The moment to name is the one before the file was read or stamped: a later moment makes the
//! file look older than it was.

use std::time::{SystemTime, UNIX_EPOCH};

/// How old a file's newest time must be, when its stamp is taken, for an equal stamp later to
/// prove the file was not written since. Two seconds covers one FAT or exFAT timestamp tick and a
/// rewrite of the same size inside one tick.
pub const SETTLE_NANOSECONDS: i128 = 2_000_000_000;

/// Nanoseconds since the epoch now: the `read_at_ns` to take before reading or stamping a file.
pub fn now_nanoseconds() -> i128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| i128::try_from(elapsed.as_nanos()).unwrap_or(0))
}

/// `time` in whole milliseconds since 1970, rounded down and negative before it: what a file's
/// `lastModified` is to the page. A time past what 64 bits hold is the last one they do.
pub fn epoch_milliseconds(time: SystemTime) -> i64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(after) => i64::try_from(after.as_millis()).unwrap_or(i64::MAX),
        Err(before) => i64::try_from(before.duration().as_nanos().div_ceil(1_000_000))
            .map_or(i64::MIN, |milliseconds| -milliseconds),
    }
}

/// Whether a file last changed at `changed_ns` was at least [`SETTLE_NANOSECONDS`] old at
/// `read_at_ns`. A time in the future is never settled.
pub fn is_settled_at(changed_ns: i128, read_at_ns: i128) -> bool {
    read_at_ns.saturating_sub(changed_ns) >= SETTLE_NANOSECONDS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_time_before_1970_is_negative_and_rounds_down() {
        use std::time::Duration;
        // Windows keeps a time in steps of 100 nanoseconds.
        let at = |nanoseconds: u64| Duration::from_nanos(nanoseconds);
        assert_eq!(epoch_milliseconds(UNIX_EPOCH + at(1_999_900)), 1);
        assert_eq!(epoch_milliseconds(UNIX_EPOCH - at(100)), -1);
        assert_eq!(epoch_milliseconds(UNIX_EPOCH - at(1_500_000)), -2);
        assert_eq!(epoch_milliseconds(UNIX_EPOCH - at(2_000_000)), -2);
    }

    /// Windows holds no time this late.
    #[cfg(unix)]
    #[test]
    fn a_time_past_what_64_bits_hold_is_the_last_one_they_do() {
        use std::time::Duration;
        let last = UNIX_EPOCH + Duration::from_secs(9_223_372_036_854_775);
        assert_eq!(epoch_milliseconds(last), 9_223_372_036_854_775_000);
        assert_eq!(epoch_milliseconds(last + Duration::from_secs(1)), i64::MAX);
    }

    #[test]
    fn a_file_is_settled_once_two_seconds_separate_its_change_from_the_read() {
        let read_at = 10_000_000_000;
        assert!(!is_settled_at(read_at, read_at));
        assert!(!is_settled_at(read_at - SETTLE_NANOSECONDS + 1, read_at));
        assert!(is_settled_at(read_at - SETTLE_NANOSECONDS, read_at));
        assert!(
            !is_settled_at(read_at + 5, read_at),
            "a time in the future is never trusted"
        );
    }
}
