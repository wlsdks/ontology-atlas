//! The last [`DAYS`] days as the reader's clock names them, today among them.

use atlas_contract::wire;
use time::{Date, Duration, OffsetDateTime, UtcOffset};

use super::DAYS;

#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) struct ZoneOffset {
    /// Minutes from 1970 to the first at which it holds.
    pub(super) from_minute: u32,
    /// From UTC.
    pub(super) minutes_east: i32,
}

pub(crate) struct Calendar {
    now: OffsetDateTime,
    today: Date,
    /// Every distance of the reader's clock from UTC, in order: summer time changes it within a year.
    zone: Vec<(i64, UtcOffset)>,
}

impl Calendar {
    /// `zone` has the oldest offset first; without one a day is UTC's.
    pub(crate) fn at(now: OffsetDateTime, zone: &[ZoneOffset]) -> Self {
        let zone = zone.iter().map(|offset| {
            let from = i64::from(offset.from_minute) * 60;
            let seconds = offset.minutes_east.saturating_mul(60);
            let east = UtcOffset::from_whole_seconds(seconds).unwrap_or(UtcOffset::UTC);
            (from, east)
        });
        let mut calendar = Self {
            now,
            today: now.date(),
            zone: zone.collect(),
        };
        if let Some(today) = calendar.day_of(now.unix_timestamp()) {
            calendar.today = today;
        }
        calendar
    }

    /// O(log offsets).
    fn offset_at(&self, epoch_seconds: i64) -> UtcOffset {
        let after = self
            .zone
            .partition_point(|(from, _)| *from <= epoch_seconds);
        self.zone
            .get(after.saturating_sub(1))
            .map_or(UtcOffset::UTC, |(_, east)| *east)
    }

    fn day_of(&self, epoch_seconds: i64) -> Option<Date> {
        let moment = OffsetDateTime::from_unix_timestamp(epoch_seconds).ok()?;
        let local = moment.checked_to_offset(self.offset_at(epoch_seconds))?;
        Some(local.date())
    }

    /// How many days before today, or nothing outside the last [`DAYS`].
    pub(super) fn days_ago(&self, epoch_seconds: i64) -> Option<usize> {
        let ago = (self.today - self.day_of(epoch_seconds)?).whole_days();
        usize::try_from(ago).ok().filter(|ago| *ago < DAYS)
    }

    /// How many days before today: none for a moment after it, and [`DAYS`] for any before the last
    /// [`DAYS`].
    pub(super) fn days_since(&self, epoch_seconds: i64) -> usize {
        match self.days_ago(epoch_seconds) {
            Some(ago) => ago,
            None if epoch_seconds > self.now.unix_timestamp() => 0,
            None => DAYS,
        }
    }

    /// `YYYY-MM-DD`.
    pub(super) fn date(&self, days_ago: usize) -> String {
        text(self.today.saturating_sub(days(days_ago)))
    }

    /// `YYYY-MM-DD` of any moment, also one before the year.
    pub(super) fn date_of(&self, epoch_seconds: i64) -> Option<String> {
        self.day_of(epoch_seconds).map(text)
    }

    /// A moment before the first of the days, whatever the zone, in epoch seconds.
    pub(super) fn before_the_first(&self) -> i64 {
        self.now.saturating_sub(days(DAYS + 1)).unix_timestamp()
    }
}

fn days(count: usize) -> Duration {
    Duration::days(i64::try_from(count).unwrap_or(0))
}

fn text(day: Date) -> String {
    let (year, month, day) = day.to_calendar_date();
    format!("{year:04}-{:02}-{day:02}", u8::from(month))
}
