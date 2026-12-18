//! How far the sources are into wiki pages, and since when: the numbers and the line of the
//! progress band. A source counts only when it is compiled, and its day is the `compiled_at` its
//! page records, never Git's.

use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::changes::count;
use super::reader::{LibraryReader, first_day_of, iso_day, month_of};
use super::sources::{LibrarySource, SourceCompileState};

/// A point a day while the line is at most this many days long, and a point a week past it.
const DAY_POINTS_MAX: i32 = 90;
/// A point a week while there are at most this many, and months past it.
const POINTS_MAX: i32 = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum SourceProgressUnit {
    Day,
    Week,
    Month,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct SourceProgressPoint {
    /// The first day it stands for, `YYYY-MM-DD`.
    pub start: String,
    /// The last day it stands for, at most today; `count` is as of this day.
    pub end: String,
    pub count: u32,
}

/// Sources per state, each state named as a row names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub struct SourcesByState {
    pub not_compiled: u32,
    pub compiled: u32,
    pub partial: u32,
    pub stale: u32,
    pub checking: u32,
    pub unreadable: u32,
}

impl SourcesByState {
    fn add(&mut self, state: SourceCompileState) {
        let count = match state {
            SourceCompileState::NotCompiled => &mut self.not_compiled,
            SourceCompileState::Compiled => &mut self.compiled,
            SourceCompileState::Partial => &mut self.partial,
            SourceCompileState::Stale => &mut self.stale,
            SourceCompileState::Checking => &mut self.checking,
            SourceCompileState::Unreadable => &mut self.unreadable,
        };
        *count += 1;
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct SourceProgress {
    pub total: u32,
    pub compiled: u32,
    /// Sources with nothing to write a page from; `byState` counts them as `not-compiled`.
    pub blank: u32,
    pub by_state: SourcesByState,
    /// `compiled / total` in percent, rounded down; 100 only when every source is compiled.
    pub percent: u32,
    /// Between 0 and 1 %, where `percent` alone would read 0.
    pub under_one_percent: bool,
    /// Pages written today.
    pub today: u32,
    /// Compiled sources whose page records no date, or one after today.
    pub undated: u32,
    pub unit: SourceProgressUnit,
    /// Units per point: 1, or more months once months alone are too many points.
    pub step: u32,
    /// Cumulative, the oldest first, up to the point that holds today; empty when nothing is dated.
    pub series: Vec<SourceProgressPoint>,
}

/// The points the line is drawn by.
struct Buckets {
    unit: SourceProgressUnit,
    step: i32,
    count: i32,
    first: i32,
}

/// Weeks since 1970 that start on a Monday; 1970-01-01 was a Thursday.
fn week_of(day: i32) -> i32 {
    (day + 3).div_euclid(7)
}

impl Buckets {
    fn of(first: i32, today: i32) -> Self {
        let days = today - first + 1;
        let weeks = week_of(today) - week_of(first) + 1;
        let (unit, step, count) = if days <= DAY_POINTS_MAX {
            (SourceProgressUnit::Day, 1, days)
        } else if weeks <= POINTS_MAX {
            (SourceProgressUnit::Week, 1, weeks)
        } else {
            let months = month_of(today) - month_of(first) + 1;
            let step = (months + POINTS_MAX - 1) / POINTS_MAX;
            (SourceProgressUnit::Month, step, (months + step - 1) / step)
        };
        Self {
            unit,
            step,
            count,
            first,
        }
    }

    fn start(&self, bucket: i32) -> i32 {
        match self.unit {
            SourceProgressUnit::Day => self.first + bucket,
            SourceProgressUnit::Week => ((week_of(self.first) + bucket) * 7 - 3).max(self.first),
            SourceProgressUnit::Month => {
                first_day_of(month_of(self.first) + bucket * self.step).max(self.first)
            }
        }
    }

    /// One point per bucket over `days`, which are in order.
    fn series(&self, days: &[i32], today: i32) -> Vec<SourceProgressPoint> {
        (0..self.count)
            .map(|bucket| {
                let next = bucket + 1;
                let end = if next < self.count {
                    self.start(next) - 1
                } else {
                    today
                };
                SourceProgressPoint {
                    start: iso_day(self.start(bucket)),
                    end: iso_day(end),
                    count: count(days.partition_point(|&day| day <= end)),
                }
            })
            .collect()
    }
}

/// O(sources log sources), and at most 120 points.
pub(super) fn source_progress<'a>(
    sources: impl IntoIterator<Item = &'a LibrarySource>,
    reader: &LibraryReader,
) -> SourceProgress {
    let today = reader.today();
    let mut by_state = SourcesByState::default();
    let (mut total, mut blank, mut undated) = (0, 0, 0);
    let mut days = Vec::new();
    for source in sources {
        total += 1;
        blank += u32::from(source.is_blank);
        by_state.add(source.state);
        if source.state != SourceCompileState::Compiled {
            continue;
        }
        // Agents copy `compiled_at`, so a day after today is not believed.
        match source.compiled_day.filter(|&day| day <= today) {
            Some(day) => days.push(day),
            None => undated += 1,
        }
    }
    days.sort_unstable();
    let buckets = days.first().map(|&first| Buckets::of(first, today));
    let compiled = by_state.compiled;
    let percent = u64::from(compiled) * 100 / u64::from(total).max(1);
    SourceProgress {
        total,
        compiled,
        blank,
        by_state,
        percent: u32::try_from(percent).unwrap_or(100),
        under_one_percent: compiled > 0 && percent == 0,
        today: count(days.len() - days.partition_point(|&day| day < today)),
        undated,
        unit: buckets
            .as_ref()
            .map_or(SourceProgressUnit::Day, |buckets| buckets.unit),
        step: buckets
            .as_ref()
            .map_or(1, |buckets| buckets.step.unsigned_abs()),
        series: buckets.map_or_else(Vec::new, |buckets| buckets.series(&days, today)),
    }
}
