//! Your figures, week by week: one row per kind raised at any check, a starting point that is the
//! first check's backfilled 7 days, then one cell per 7 days counted from that check's own time
//! (not calendar weeks, and not cut at midnight), and a tick per Keep not undone. Only a row's
//! `day_at_ms` uses a day boundary, UTC midnight.

use super::units::{mean, units};
use super::verdict::MIN_SESSIONS;
use super::WEEK_MS;
use crate::harness_improve::contract::{
    Findings, Kind, LedgerKeep, SessionRow, Tick, WeekCell, Weekly, WeeklyRow, FIGURE_RULE,
};
use std::collections::{BTreeMap, BTreeSet};

/// Where the weeks begin: the first week cell any earlier check drew, else this check.
fn anchor(previous: Option<&Findings>, now_ms: u64) -> u64 {
    previous
        .into_iter()
        .flat_map(|findings| &findings.weekly.rows)
        .filter_map(|row| row.weeks.first())
        .map(|cell| cell.week_at_ms)
        .min()
        .unwrap_or(now_ms)
}

fn week_mean(rows: &[&SessionRow], kind: Kind, from: u64, to: u64) -> Option<f64> {
    let values: Vec<f64> = units(rows, kind)
        .iter()
        .filter(|unit| unit.started_at_ms >= from && unit.started_at_ms < to)
        .filter_map(|unit| unit.figure)
        .collect();
    mean(&values)
}

/// When each session began: its earliest file, a subagent run being a file of its session, as
/// `units` places a session's figure in a week. O(rows log rows).
fn session_starts(rows: &[&SessionRow]) -> Vec<u64> {
    let mut starts: BTreeMap<&str, u64> = BTreeMap::new();
    for row in rows {
        let start = starts
            .entry(row.session8.as_str())
            .or_insert(row.started_at_ms);
        *start = (*start).min(row.started_at_ms);
    }
    starts.into_values().collect()
}

pub(super) fn weekly(
    rows: &[&SessionRow],
    raised: &[Kind],
    keeps: &[LedgerKeep],
    previous: Option<&Findings>,
    now_ms: u64,
) -> Weekly {
    let start = anchor(previous, now_ms);
    let earlier: Vec<&WeeklyRow> = previous
        .into_iter()
        .flat_map(|findings| &findings.weekly.rows)
        .collect();
    let kinds: BTreeSet<Kind> = earlier
        .iter()
        .map(|row| row.kind)
        .chain(raised.iter().copied())
        .chain(keeps.iter().map(|keep| keep.kind))
        .collect();
    let same_rule = previous.is_some_and(|findings| findings.weekly.figure_rule == FIGURE_RULE);
    let weeks = now_ms.saturating_sub(start) / WEEK_MS + 1;
    let rows_out = kinds
        .into_iter()
        .map(|kind| {
            let starting_point = match earlier.iter().find(|row| row.kind == kind) {
                Some(row) if same_rule => row.starting_point,
                _ => week_mean(rows, kind, start.saturating_sub(WEEK_MS), start),
            };
            let mut ticks: Vec<Tick> = keeps
                .iter()
                .filter(|keep| keep.kind == kind && keep.undone_at_ms.is_none())
                .map(|keep| Tick {
                    at_ms: keep.at_ms,
                    kind,
                })
                .collect();
            ticks.sort_by_key(|tick| tick.at_ms);
            WeeklyRow {
                kind,
                starting_point,
                weeks: (0..weeks)
                    .map(|index| {
                        let from = start + index * WEEK_MS;
                        WeekCell {
                            week_at_ms: from,
                            value: week_mean(rows, kind, from, from + WEEK_MS),
                        }
                    })
                    .collect(),
                ticks,
            }
        })
        .collect();
    let starts = session_starts(rows);
    let sessions_in = |from: u64, to: u64| -> u32 {
        let count = starts.iter().filter(|at| (from..to).contains(*at)).count();
        u32::try_from(count).unwrap_or(u32::MAX)
    };
    let starting_sessions = previous
        .filter(|_| same_rule)
        .and_then(|findings| findings.weekly.starting_sessions)
        .unwrap_or_else(|| sessions_in(start.saturating_sub(WEEK_MS), start));
    let week_sessions: Vec<u32> = (0..weeks)
        .map(|index| {
            let from = start + index * WEEK_MS;
            sessions_in(from, from + WEEK_MS)
        })
        .collect();
    let this_week_early = week_sessions
        .last()
        .is_some_and(|count| *count < MIN_SESSIONS);
    Weekly {
        rows: rows_out,
        starting_sessions: Some(starting_sessions),
        week_sessions,
        this_week_early,
        figure_rule: FIGURE_RULE,
    }
}

/// `since.delta`: the sum of the Keep rows' byte deltas, kept changes only; `Some` only when
/// negative, so never while every Keep adds bytes.
pub fn since_delta(keeps: &[LedgerKeep]) -> Option<i64> {
    let sum: i64 = keeps
        .iter()
        .filter(|keep| keep.undone_at_ms.is_none())
        .map(|keep| i64::try_from(keep.write.bytes_added).unwrap_or(i64::MAX))
        .fold(0_i64, i64::saturating_add);
    (sum < 0).then_some(sum)
}
