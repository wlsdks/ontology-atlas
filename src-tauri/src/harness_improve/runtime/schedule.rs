//! When a check may start and when a running one must pause, as the spec's table says. Pure
//! functions of times and one gauge reading, so a test drives them with a fake clock and load.

use super::env::{Gauge, Pressure};

pub(crate) const MINUTE_MS: u64 = 60 * 1000;
pub(crate) const HOUR_MS: u64 = 60 * MINUTE_MS;
/// The look's period.
pub(crate) const LOOK_MS: u64 = MINUTE_MS;
/// Start-up stays fast.
pub(crate) const APP_OPEN_MS: u64 = 2 * MINUTE_MS;
/// About daily, counted from the last check's start.
pub(crate) const SINCE_LAST_MS: u64 = 20 * HOUR_MS;
/// Past due by this much, load no longer holds a check.
pub(crate) const OVERDUE_MS: u64 = 24 * HOUR_MS;
/// A session written more recently than this is still going.
pub(crate) const SESSION_IDLE_MS: u64 = 30 * MINUTE_MS;
/// A running check rechecks the gauge at least this often, and a paused one waits this long.
pub(crate) const PROBE_MS: u64 = 5 * 1000;

/// What started a check.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Trigger {
    /// The 60 s look; `overdue` once the 24 h deadline passed, which drops the load condition.
    Background { overdue: bool },
    /// Check now: ignores load and the timing conditions.
    Now,
}

impl Trigger {
    /// Whether load can hold or pause this check.
    pub(crate) fn heeds_load(self) -> bool {
        matches!(self, Trigger::Background { overdue: false })
    }
}

/// The time conditions: the app open 2 minutes, and 20 hours since the last check began.
pub(crate) fn time_holds(now_ms: u64, opened_at_ms: u64, started_at_ms: Option<u64>) -> bool {
    now_ms.saturating_sub(opened_at_ms) >= APP_OPEN_MS
        && started_at_ms.is_none_or(|started| now_ms.saturating_sub(started) >= SINCE_LAST_MS)
}

/// Whether the check is 24 hours past due. A repository never checked is due from its notice.
pub(crate) fn overdue(now_ms: u64, started_at_ms: Option<u64>, notice_at_ms: u64) -> bool {
    let due_at = started_at_ms.map_or(notice_at_ms, |started| started + SINCE_LAST_MS);
    now_ms >= due_at.saturating_add(OVERDUE_MS)
}

/// Memory pressure is Normal. A level macOS names outside its three reads as Normal, as Work
/// status reads it: no hold on doubt.
pub(crate) fn pressure_holds(gauge: &dyn Gauge) -> bool {
    matches!(gauge.pressure(), Some(Pressure::Normal) | None)
}

/// Both load averages under half the logical cores; no reading holds the check.
pub(crate) fn load_holds(gauge: &dyn Gauge) -> bool {
    let half = f64::from(gauge.logical_cores().max(1)) / 2.0;
    gauge
        .load_averages()
        .is_some_and(|(one, five)| one < half && five < half)
}

/// A running check's recheck: pressure always, and before the deadline the 1-minute load.
pub(crate) fn running_holds(gauge: &dyn Gauge, trigger: Trigger) -> bool {
    if !pressure_holds(gauge) {
        return false;
    }
    if !trigger.heeds_load() {
        return true;
    }
    let half = f64::from(gauge.logical_cores().max(1)) / 2.0;
    gauge.load_averages().is_some_and(|(one, _)| one < half)
}

/// The start condition after the timing and something new: pressure, and load before the
/// deadline.
pub(crate) fn busy_holds(gauge: &dyn Gauge, overdue: bool) -> bool {
    pressure_holds(gauge) && (overdue || load_holds(gauge))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixed(Option<Pressure>, Option<(f64, f64)>);

    impl Gauge for Fixed {
        fn pressure(&self) -> Option<Pressure> {
            self.0
        }
        fn load_averages(&self) -> Option<(f64, f64)> {
            self.1
        }
        fn logical_cores(&self) -> u32 {
            18
        }
    }

    #[test]
    fn time_waits_two_minutes_after_opening_and_twenty_hours_after_the_last_start() {
        assert!(!time_holds(APP_OPEN_MS - 1, 0, None));
        assert!(time_holds(APP_OPEN_MS, 0, None));
        let started = 10 * HOUR_MS;
        assert!(!time_holds(started + SINCE_LAST_MS - 1, 0, Some(started)));
        assert!(time_holds(started + SINCE_LAST_MS, 0, Some(started)));
    }

    #[test]
    fn overdue_counts_from_due_and_from_the_notice_before_any_check() {
        assert!(!overdue(SINCE_LAST_MS + OVERDUE_MS - 1, Some(0), 0));
        assert!(overdue(SINCE_LAST_MS + OVERDUE_MS, Some(0), 0));
        assert!(!overdue(OVERDUE_MS - 1, None, 0));
        assert!(overdue(OVERDUE_MS, None, 0));
    }

    #[test]
    fn the_measured_morning_holds_a_check_until_the_deadline() {
        // 2026-12-11 17:46 on 18 cores: 4.93, 27.00.
        let measured = Fixed(Some(Pressure::Normal), Some((4.93, 27.0)));
        assert!(!busy_holds(&measured, false));
        assert!(busy_holds(&measured, true));
        let half = Fixed(Some(Pressure::Normal), Some((9.0, 1.0)));
        assert!(
            !busy_holds(&half, false),
            "half the cores is not under half"
        );
        let quiet = Fixed(Some(Pressure::Normal), Some((8.99, 8.99)));
        assert!(busy_holds(&quiet, false));
        let unread = Fixed(Some(Pressure::Normal), None);
        assert!(!busy_holds(&unread, false));
        assert!(busy_holds(&unread, true));
    }

    #[test]
    fn pressure_holds_every_check_even_overdue_and_now() {
        let warning = Fixed(Some(Pressure::Warning), Some((0.1, 0.1)));
        assert!(!busy_holds(&warning, true));
        assert!(!running_holds(&warning, Trigger::Now));
        let critical = Fixed(Some(Pressure::Critical), Some((0.1, 0.1)));
        assert!(!running_holds(
            &critical,
            Trigger::Background { overdue: true }
        ));
    }

    #[test]
    fn a_running_check_heeds_the_one_minute_load_only_before_the_deadline() {
        let busy = Fixed(Some(Pressure::Normal), Some((12.0, 1.0)));
        assert!(!running_holds(
            &busy,
            Trigger::Background { overdue: false }
        ));
        assert!(running_holds(&busy, Trigger::Background { overdue: true }));
        assert!(running_holds(&busy, Trigger::Now));
        let five_only = Fixed(Some(Pressure::Normal), Some((1.0, 12.0)));
        assert!(running_holds(
            &five_only,
            Trigger::Background { overdue: false }
        ));
    }
}
